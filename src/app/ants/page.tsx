"use client";

import { useEffect, useRef, useState } from "react";

import { useGpu } from "@/providers/gpu-provider";
import { SIM_HEIGHT, SIM_WIDTH, defaultParams } from "@/shaders/ants/schemas";
import {
  type AntSimulation,
  createAntSimulation,
} from "@/shaders/ants/simulation";

const controls = [
  { key: "moveSpeed", label: "Move speed", min: 0, max: 150, step: 1 },
  { key: "turnSpeed", label: "Turn speed", min: 0, max: 40, step: 0.5 },
  { key: "wander", label: "Wander", min: 0, max: 15, step: 0.1 },
  { key: "sensorAngle", label: "Sensor angle", min: 0, max: 1.5, step: 0.01 },
  {
    key: "sensorDistance",
    label: "Sensor distance",
    min: 1,
    max: 40,
    step: 0.5,
  },
  { key: "depositAmount", label: "Deposit", min: 0, max: 10, step: 0.1 },
  { key: "trailFalloff", label: "Trail falloff (s)", min: 1, max: 60, step: 1 },
  { key: "diffuseRate", label: "Diffuse", min: 0, max: 10, step: 0.1 },
  { key: "decayRate", label: "Decay", min: 0, max: 0.5, step: 0.005 },
] as const;

type ControlKey = (typeof controls)[number]["key"];

export default function AntsPage() {
  const { root, error } = useGpu();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<AntSimulation>(null);
  const brushRef = useRef({ x: 0, y: 0, active: false, pressed: false });
  const [delivered, setDelivered] = useState(0);
  const [values, setValues] = useState<Record<ControlKey, number>>(
    () =>
      Object.fromEntries(
        controls.map((c) => [c.key, defaultParams[c.key]]),
      ) as Record<ControlKey, number>,
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!root || !canvas) return;

    canvas.width = SIM_WIDTH;
    canvas.height = SIM_HEIGHT;
    const context = root.configureContext({
      canvas,
      alphaMode: "premultiplied",
    });
    const sim = createAntSimulation(root);
    simRef.current = sim;

    let frame = 0;
    let last = performance.now();
    const start = last;
    const loop = (now: number) => {
      const dt = Math.min((now - last) / 1000, 1 / 20);
      last = now;
      const { x, y, active, pressed } = brushRef.current;
      brushRef.current.pressed = false;
      sim.brush.write({
        position: [x, y],
        radius: 12,
        down: active || pressed ? 1 : 0,
      });
      sim.frame(context, dt, (now - start) / 1000);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    // Reading back is asynchronous: it resolves once the GPU gets there,
    // without stalling the frame loop.
    const poll = setInterval(async () => {
      const count = await sim.delivered();
      if (simRef.current === sim) setDelivered(count);
    }, 500);

    return () => {
      cancelAnimationFrame(frame);
      clearInterval(poll);
      simRef.current = null;
      sim.destroy();
    };
  }, [root]);

  if (error) return <p>WebGPU isn&apos;t available here: {error}</p>;

  const updateBrush = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    brushRef.current.x = ((e.clientX - rect.left) / rect.width) * SIM_WIDTH;
    brushRef.current.y = ((e.clientY - rect.top) / rect.height) * SIM_HEIGHT;
  };

  return (
    <div className="my-4 space-y-4">
      <canvas
        ref={canvasRef}
        className="block aspect-video w-full max-w-5xl cursor-crosshair rounded border border-gray-300 bg-black"
        onPointerDown={(e) => {
          updateBrush(e);
          brushRef.current.active = true;
          brushRef.current.pressed = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={updateBrush}
        onPointerUp={() => (brushRef.current.active = false)}
      />
      <p className="text-sm">
        Food delivered: <span className="tabular-nums">{delivered}</span>
        <span className="ml-4 text-gray-500">
          Drag on the map to drop food.
        </span>
      </p>
      <div className="grid max-w-5xl grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        {controls.map((c) => (
          <label key={c.key} className="flex items-center gap-3 text-sm">
            <span className="w-32 shrink-0">{c.label}</span>
            <input
              type="range"
              className="flex-1"
              min={c.min}
              max={c.max}
              step={c.step}
              value={values[c.key]}
              onChange={(e) => {
                const value = Number(e.target.value);
                setValues((v) => ({ ...v, [c.key]: value }));
                simRef.current?.params.patch({ [c.key]: value });
              }}
            />
            <span className="w-12 text-right tabular-nums">
              {values[c.key].toFixed(c.step < 1 ? 2 : 0)}
            </span>
          </label>
        ))}
      </div>
      <button
        type="button"
        className="rounded border border-gray-300 px-3 py-1 text-sm"
        onClick={() => {
          simRef.current?.reset();
          setDelivered(0);
        }}
      >
        Reset
      </button>
    </div>
  );
}
