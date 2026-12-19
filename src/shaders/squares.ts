import { type TgpuRoot, d, tgpu } from "typegpu";

// The Part 1 compute example (out[i] = i * i), written with TypeGPU.
// `count` is captured as a constant, so each count compiles its own shader.
export function createSquares(root: TgpuRoot, count: number) {
  const output = root.createMutable(d.arrayOf(d.u32, count));

  // Explicit form: we choose the workgroup size and do the bounds check.
  const squares = tgpu.computeFn({
    workgroupSize: [64],
    in: { gid: d.builtin.globalInvocationId },
  })(({ gid }) => {
    "use gpu";
    // The last workgroup can run past the end of the array.
    if (gid.x >= count) {
      return;
    }
    output.$[gid.x] = gid.x * gid.x;
  });
  const explicitPipeline = root.createComputePipeline({ compute: squares });

  // Guarded form: TypeGPU picks the workgroup size and adds the check.
  const guardedPipeline = root.createGuardedComputePipeline((i) => {
    "use gpu";
    output.$[i] = i * i;
  });

  return {
    async runExplicit() {
      explicitPipeline.dispatchWorkgroups(Math.ceil(count / 64));
      return output.read();
    },

    async runGuarded() {
      guardedPipeline.dispatchThreads(count);
      return output.read();
    },

    destroy() {
      output.buffer.destroy();
    },
  };
}
