"use client";

import { useEffect, useRef, useState } from "react";

import { useGpu } from "@/providers/gpu-provider";
import {
  GRID_HEIGHT,
  GRID_WIDTH,
  type Life,
  createLife,
} from "@/shaders/life/simulation";

export default function LifePage() {
  const { root, error } = useGpu();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lifeRef = useRef<Life>(null);
  const [steps, setSteps] = useState(1);
  const stepsRef = useRef(steps);
  // `pressed` latches a click that starts and ends between two frames.
  const brushRef = useRef({ x: 0, y: 0, active: false, pressed: false });

  useEffect(() => {
    stepsRef.current = steps;
  }, [steps]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!root || !canvas) return;

    canvas.width = GRID_WIDTH * 4;
    canvas.height = GRID_HEIGHT * 4;
    const context = root.configureContext({
      canvas,
      alphaMode: "premultiplied",
    });
    const life = createLife(root);
    lifeRef.current = life;

    let frame = 0;
    const loop = () => {
      const { x, y, active, pressed } = brushRef.current;
      brushRef.current.pressed = false;
      life.brush.write({
        position: [x, y],
        radius: 3,
        down: active || pressed ? 1 : 0,
      });
      life.frame(context, stepsRef.current);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      lifeRef.current = null;
      life.destroy();
    };
  }, [root]);

  if (error) return <p>WebGPU isn&apos;t available here: {error}</p>;

  // Canvas pixels -> grid cells.
  const updateBrush = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    brushRef.current.x = ((e.clientX - rect.left) / rect.width) * GRID_WIDTH;
    brushRef.current.y = ((e.clientY - rect.top) / rect.height) * GRID_HEIGHT;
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
      <div className="flex max-w-5xl flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-3">
          Generations per frame
          <input
            type="range"
            min={0}
            max={10}
            value={steps}
            onChange={(e) => setSteps(Number(e.target.value))}
          />
          <span className="w-6 tabular-nums">{steps}</span>
        </label>
        <button
          type="button"
          className="rounded border border-gray-300 px-3 py-1"
          onClick={() => lifeRef.current?.randomize()}
        >
          Randomize
        </button>
        <button
          type="button"
          className="rounded border border-gray-300 px-3 py-1"
          onClick={() => lifeRef.current?.clear()}
        >
          Clear
        </button>
        <span className="text-gray-500">Drag on the grid to draw cells.</span>
      </div>
    </div>
  );
}
