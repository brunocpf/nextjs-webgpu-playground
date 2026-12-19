"use client";

import { useState } from "react";

import { useGpu } from "@/providers/gpu-provider";
import { createSquares } from "@/shaders/squares";

type Result = { label: string; values: number[]; ms: number; ok: boolean };

export default function SquaresPage() {
  const { root, error } = useGpu();
  const [count, setCount] = useState(1000);
  const [results, setResults] = useState<Result[]>([]);

  if (error) return <p>WebGPU isn&apos;t available here: {error}</p>;
  if (!root) return <p>Initializing WebGPU…</p>;

  async function run() {
    if (!root) return;
    const squares = createSquares(root, count);
    const next: Result[] = [];
    for (const [label, runFn] of [
      ["computeFn + dispatchWorkgroups", squares.runExplicit],
      ["createGuardedComputePipeline + dispatchThreads", squares.runGuarded],
    ] as const) {
      const start = performance.now();
      const values = await runFn();
      const ms = performance.now() - start;
      // Check every value against the CPU (u32 math wraps, like the GPU's).
      const ok = values.every((v, i) => v === Math.imul(i, i) >>> 0);
      next.push({ label, values: values.slice(0, 12), ms, ok });
    }
    squares.destroy();
    setResults(next);
  }

  return (
    <div className="my-4 max-w-3xl space-y-4">
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          Count
          <input
            type="number"
            className="w-32 rounded border border-gray-300 px-2 py-1"
            min={1}
            max={10_000_000}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </label>
        <button
          type="button"
          className="rounded border border-gray-300 px-3 py-1 text-sm"
          onClick={run}
        >
          Run
        </button>
      </div>
      {results.map((r) => (
        <div key={r.label} className="text-sm">
          <p className="font-semibold">{r.label}</p>
          <p className="font-mono">
            [{r.values.join(", ")}
            {count > 12 ? ", …" : ""}]
          </p>
          <p>
            {r.ok ? "All values match the CPU" : "Mismatch!"} ·{" "}
            {r.ms.toFixed(1)} ms including the read back
          </p>
        </div>
      ))}
    </div>
  );
}
