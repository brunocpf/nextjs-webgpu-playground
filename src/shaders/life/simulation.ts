import { randf } from "@typegpu/noise";
import { type TgpuRoot, d, std, tgpu } from "typegpu";

export const GRID_WIDTH = 320;
export const GRID_HEIGHT = 180;
const W = GRID_WIDTH;
const H = GRID_HEIGHT;

// One u32 per cell: 1 = alive, 0 = dead.
const Cells = d.arrayOf(d.u32, W * H);

const Brush = d.struct({
  position: d.vec2f, // in cells
  radius: d.f32,
  down: d.u32, // 1 while the pointer is pressed
});

// The step reads one generation and writes the next. Two buffers swap roles
// every step, so the shader is written against a layout, not a buffer.
const stepLayout = tgpu.bindGroupLayout({
  current: { storage: Cells },
  next: { storage: Cells, access: "mutable" },
});

// Painting and drawing both touch a single buffer: whichever is current.
const paintLayout = tgpu.bindGroupLayout({
  cells: { storage: Cells, access: "mutable" },
});
const displayLayout = tgpu.bindGroupLayout({
  cells: { storage: Cells },
});

const cellIndex = (x: number, y: number) => {
  "use gpu";
  // Wrap around the edges, so the grid is a torus.
  const wx = (x + W) % W;
  const wy = (y + H) % H;
  return d.u32(wy * W + wx);
};

const step = tgpu.computeFn({
  workgroupSize: [8, 8],
  in: { gid: d.builtin.globalInvocationId },
})(({ gid }) => {
  "use gpu";
  if (gid.x >= W || gid.y >= H) {
    return;
  }
  const x = d.i32(gid.x);
  const y = d.i32(gid.y);

  // Sum the 3x3 block, then take the cell itself back out.
  let neighbors = d.u32(0);
  for (const dy of tgpu.unroll([-1, 0, 1])) {
    for (const dx of tgpu.unroll([-1, 0, 1])) {
      neighbors += stepLayout.$.current[cellIndex(x + dx, y + dy)];
    }
  }
  const self = stepLayout.$.current[cellIndex(x, y)];
  neighbors -= self;

  let alive = d.u32(0);
  if (neighbors === 3 || (neighbors === 2 && self === 1)) {
    alive = 1;
  }
  stepLayout.$.next[cellIndex(x, y)] = alive;
});

export function createLife(root: TgpuRoot) {
  const brush = root.createUniform(Brush);
  const cells = [0, 1].map(() => root.createBuffer(Cells).$usage("storage"));

  const paint = tgpu.computeFn({
    workgroupSize: [8, 8],
    in: { gid: d.builtin.globalInvocationId },
  })(({ gid }) => {
    "use gpu";
    if (gid.x >= W || gid.y >= H || brush.$.down === 0) {
      return;
    }
    const cell = d.vec2f(d.f32(gid.x), d.f32(gid.y));
    if (std.distance(cell, brush.$.position) < brush.$.radius) {
      paintLayout.$.cells[gid.y * W + gid.x] = 1;
    }
  });

  // Reset runs once, not every frame, so the guarded form is fine here.
  const randomize = root.createGuardedComputePipeline((x, y) => {
    "use gpu";
    randf.seed2(d.vec2f(d.f32(x) / W, d.f32(y) / H));
    let alive = d.u32(0);
    if (randf.sample() < 0.25) {
      alive = 1;
    }
    paintLayout.$.cells[y * W + x] = alive;
  });

  const stepPipeline = root.createComputePipeline({ compute: step });
  const paintPipeline = root.createComputePipeline({ compute: paint });

  const render = root.createRenderPipeline({
    vertex: tgpu.vertexFn({
      in: { vertexIndex: d.builtin.vertexIndex },
      out: { position: d.builtin.position, uv: d.vec2f },
    })(({ vertexIndex }) => {
      "use gpu";
      const corners = [d.vec2f(-1, -1), d.vec2f(3, -1), d.vec2f(-1, 3)];
      const corner = corners[vertexIndex];
      return {
        position: d.vec4f(corner, 0, 1),
        uv: d.vec2f((corner.x + 1) / 2, (1 - corner.y) / 2),
      };
    }),
    fragment: tgpu.fragmentFn({
      in: { uv: d.vec2f },
      out: d.vec4f,
    })(({ uv }) => {
      "use gpu";
      const cell = std.min(
        d.vec2u(uv.mul(d.vec2f(W, H))),
        d.vec2u(W - 1, H - 1),
      );
      const alive = d.f32(displayLayout.$.cells[cell.y * W + cell.x]);
      const dead = d.vec3f(0.04, 0.05, 0.08);
      const live = d.vec3f(0.55, 0.95, 0.7);
      return d.vec4f(std.mix(dead, live, alive), 1);
    }),
  });

  // stepGroups[i] reads buffer i and writes buffer 1 - i.
  const stepGroups = [0, 1].map((i) =>
    root.createBindGroup(stepLayout, { current: cells[i], next: cells[1 - i] }),
  );
  const singleGroups = [0, 1].map((i) =>
    root.createBindGroup(paintLayout, { cells: cells[i] }),
  );
  const displayGroups = [0, 1].map((i) =>
    root.createBindGroup(displayLayout, { cells: cells[i] }),
  );

  const workgroups = [Math.ceil(W / 8), Math.ceil(H / 8)] as const;
  let current = 0;

  function randomizeCells() {
    randomize.with(singleGroups[0]).dispatchThreads(W, H);
    current = 0;
  }
  randomizeCells();

  return {
    brush,
    randomize: randomizeCells,
    clear() {
      cells[current].write(new Array(W * H).fill(0));
    },

    // Record a whole frame into one encoder: paint, `steps` generations,
    // then draw. One submit per frame.
    frame(context: GPUCanvasContext, steps: number) {
      const encoder = root.createCommandEncoder();

      const pass = encoder.beginComputePass();
      paintPipeline
        .with(pass)
        .with(singleGroups[current])
        .dispatchWorkgroups(...workgroups);
      for (let i = 0; i < steps; i++) {
        stepPipeline
          .with(pass)
          .with(stepGroups[current])
          .dispatchWorkgroups(...workgroups);
        current = 1 - current;
      }
      pass.end();

      render
        .with(encoder)
        .with(displayGroups[current])
        .withColorAttachment({ view: context, clearValue: [0, 0, 0, 1] })
        .draw(3);

      encoder.submit();
    },

    destroy() {
      brush.buffer.destroy();
      for (const buffer of cells) buffer.destroy();
    },
  };
}

export type Life = ReturnType<typeof createLife>;
