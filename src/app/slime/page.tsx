"use client";

import { useEffect, useRef, useState } from "react";

import { useGpu } from "@/providers/gpu-provider";
import { SIM_HEIGHT, SIM_WIDTH, defaultParams } from "@/shaders/slime/schemas";
import {
  type SlimeSimulation,
  createSlimeSimulation,
} from "@/shaders/slime/simulation";

const controls = [
  { key: "moveSpeed", label: "Move speed", min: 0, max: 200, step: 1 },
  { key: "turnSpeed", label: "Turn speed", min: 0, max: 40, step: 0.5 },
  {
    key: "sensorAngle",
    label: "Sensor angle",
    min: 0,
    max: Math.PI,
    step: 0.01,
  },
  {
    key: "sensorDistance",
    label: "Sensor distance",
    min: 1,
    max: 60,
    step: 0.5,
  },
  { key: "depositAmount", label: "Deposit", min: 0, max: 20, step: 0.1 },
  { key: "diffuseRate", label: "Diffuse", min: 0, max: 30, step: 0.1 },
  { key: "decayRate", label: "Decay", min: 0, max: 3, step: 0.01 },
] as const;

type ControlKey = (typeof controls)[number]["key"];

export default function SlimePage() {
  const { root, error } = useGpu();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<SlimeSimulation>(null);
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
    const sim = createSlimeSimulation(root);
    simRef.current = sim;

    let frame = 0;
    let last = performance.now();
    const start = last;

    const loop = (now: number) => {
      // Clamp so a background tab doesn't teleport every agent on return.
      const dt = Math.min((now - last) / 1000, 1 / 20);
      last = now;
      sim.step(dt, (now - start) / 1000);
      sim.draw(context);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      simRef.current = null;
      sim.destroy();
    };
  }, [root]);

  if (error) return <p>WebGPU isn&apos;t available here: {error}</p>;

  return (
    <div className="my-4 space-y-4">
      <canvas
        ref={canvasRef}
        className="block aspect-video w-full max-w-5xl rounded border border-gray-300 bg-black"
      />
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
        onClick={() => simRef.current?.reset()}
      >
        Reset
      </button>
    </div>
  );
}
