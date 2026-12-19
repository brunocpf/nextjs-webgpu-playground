import { randf } from "@typegpu/noise";
import { type TgpuRoot, d, std, tgpu } from "typegpu";

import {
  Ant,
  AntParams,
  Brush,
  FOOD_PER_CELL,
  Food,
  Pheromones,
  SIM_HEIGHT,
  SIM_WIDTH,
  defaultParams,
} from "./schemas";

const W = SIM_WIDTH;
const H = SIM_HEIGHT;

// Same ping-pong as the slime: ants deposit into `current`, then the
// diffuse pass writes a blurred, faded copy into `next`.
const trailLayout = tgpu.bindGroupLayout({
  current: { storage: Pheromones, access: "mutable" },
  next: { storage: Pheromones, access: "mutable" },
});
const displayLayout = tgpu.bindGroupLayout({
  cells: { storage: Pheromones },
});

const cellIndex = (position: d.v2f) => {
  "use gpu";
  const cell = std.clamp(
    d.vec2i(position),
    d.vec2i(0, 0),
    d.vec2i(W - 1, H - 1),
  );
  return d.u32(cell.y) * W + d.u32(cell.x);
};

// Food blobs around the nest to start with. Painting adds more.
function initialFood() {
  const food = new Array<number>(W * H).fill(0);
  const blobs = [
    [W * 0.15, H * 0.2, 28],
    [W * 0.85, H * 0.3, 22],
    [W * 0.7, H * 0.85, 30],
  ];
  for (const [cx, cy, r] of blobs) {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) {
          food[y * W + x] = FOOD_PER_CELL;
        }
      }
    }
  }
  return food;
}

export function createAntSimulation(root: TgpuRoot, antCount = 40_000) {
  const params = root.createUniform(AntParams, defaultParams);
  const brush = root.createUniform(Brush);
  const food = root.createMutable(Food);
  const delivered = root.createMutable(d.atomic(d.u32));

  // The ants are written by a compute shader and read by a vertex shader.
  // WebGPU doesn't allow writable storage in vertex shaders, so the same
  // buffer gets a mutable view and a read-only view.
  const antBuffer = root
    .createBuffer(d.arrayOf(Ant, antCount))
    .$usage("storage");
  const ants = antBuffer.as("mutable");
  const antsReadonly = antBuffer.as("readonly");

  const trails = [0, 1].map(() =>
    root.createBuffer(Pheromones).$usage("storage"),
  );

  const spawn = root.createGuardedComputePipeline((i) => {
    "use gpu";
    randf.seed(d.f32(i) / antCount + 0.5);
    ants.$[i] = Ant({
      position: params.$.nest,
      angle: randf.sample() * 2 * Math.PI,
      carrying: 0,
      timer: 0,
    });
  });

  // What an ant "smells" at a sensor: the trail it's following, plus a strong
  // pull towards food (when searching) or the nest (when carrying).
  const sense = (position: d.v2f, angle: number, carrying: number) => {
    "use gpu";
    const dir = d.vec2f(std.cos(angle), std.sin(angle));
    const sensorPos = position.add(dir.mul(params.$.sensorDistance));
    const index = cellIndex(sensorPos);
    const cell = trailLayout.$.current[index];

    let value = cell.y;
    if (carrying === 1) {
      value = cell.x;
      if (std.distance(sensorPos, params.$.nest) < params.$.nestRadius) {
        value += 10;
      }
    } else if (std.atomicLoad(food.$[index]) > 0) {
      value += 10;
    }
    return value;
  };

  const updateAnts = tgpu.computeFn({
    workgroupSize: [64],
    in: { gid: d.builtin.globalInvocationId },
  })(({ gid }) => {
    "use gpu";
    if (gid.x >= antCount) {
      return;
    }
    const i = gid.x;
    const dt = params.$.deltaTime;
    let position = d.vec2f(ants.$[i].position);
    let angle = ants.$[i].angle;
    let carrying = ants.$[i].carrying;
    let timer = ants.$[i].timer + dt;

    randf.seed2(d.vec2f(d.f32(i) / antCount, params.$.time));
    angle += (randf.sample() - 0.5) * 2 * params.$.wander * dt;

    const forward = sense(position, angle, carrying);
    const left = sense(position, angle + params.$.sensorAngle, carrying);
    const right = sense(position, angle - params.$.sensorAngle, carrying);
    const turn = params.$.turnSpeed * dt * randf.sample();
    if (left > forward && left > right) {
      angle += turn;
    } else if (right > forward && right > left) {
      angle -= turn;
    }

    const dir = d.vec2f(std.cos(angle), std.sin(angle));
    position = position.add(dir.mul(params.$.moveSpeed * dt));

    // Bounce off the walls like a ball.
    if (position.x < 0 || position.x >= W) {
      angle = Math.PI - angle;
    }
    if (position.y < 0 || position.y >= H) {
      angle = -angle;
    }
    position = std.clamp(position, d.vec2f(0, 0), d.vec2f(W - 1, H - 1));

    const index = cellIndex(position);
    const atNest = std.distance(position, params.$.nest) < params.$.nestRadius;

    if (carrying === 0) {
      // Try to take one piece of food. Many ants can stand on the same cell
      // in the same dispatch, so the check and the take are one atomic step:
      // if the counter was already empty, put the 1 back.
      if (std.atomicLoad(food.$[index]) > 0) {
        if (std.atomicSub(food.$[index], 1) > 0) {
          carrying = 1;
          angle += Math.PI;
          timer = 0;
        } else {
          std.atomicAdd(food.$[index], 1);
        }
      }
      if (atNest) {
        timer = 0;
      }
    } else if (atNest) {
      carrying = 0;
      std.atomicAdd(delivered.$, 1);
      angle += Math.PI;
      timer = 0;
    }

    // Searching ants mark the way home; ants with food mark the way to it.
    // The longer since they left, the weaker the mark.
    const strength =
      params.$.depositAmount * dt * std.exp(-timer / params.$.trailFalloff);
    if (carrying === 1) {
      trailLayout.$.current[index].y = std.min(
        1,
        trailLayout.$.current[index].y + strength,
      );
    } else {
      trailLayout.$.current[index].x = std.min(
        1,
        trailLayout.$.current[index].x + strength,
      );
    }

    ants.$[i] = Ant({ position, angle, carrying, timer });
  });

  // Blur and fade both pheromones; also copy the food amount for drawing,
  // since a fragment shader can't read atomics.
  const diffuse = tgpu.computeFn({
    workgroupSize: [8, 8],
    in: { gid: d.builtin.globalInvocationId },
  })(({ gid }) => {
    "use gpu";
    if (gid.x >= W || gid.y >= H) {
      return;
    }
    let sum = d.vec2f(0, 0);
    for (const dy of tgpu.unroll([-1, 0, 1])) {
      for (const dx of tgpu.unroll([-1, 0, 1])) {
        const neighbor = d.vec2f(d.f32(gid.x) + dx, d.f32(gid.y) + dy);
        sum = sum.add(trailLayout.$.current[cellIndex(neighbor)].xy);
      }
    }
    const index = gid.y * W + gid.x;
    const original = trailLayout.$.current[index].xy;
    const blurred = std.mix(
      original,
      sum.div(9),
      std.saturate(params.$.diffuseRate * params.$.deltaTime),
    );
    const faded = std.max(
      d.vec2f(0, 0),
      blurred.sub(params.$.decayRate * params.$.deltaTime),
    );

    // Painting food happens here too: one pass over every cell anyway.
    const here = d.vec2f(d.f32(gid.x), d.f32(gid.y));
    if (
      brush.$.down === 1 &&
      std.distance(here, brush.$.position) < brush.$.radius
    ) {
      std.atomicStore(food.$[index], FOOD_PER_CELL);
    }

    const foodHere = d.f32(std.atomicLoad(food.$[index]));
    trailLayout.$.next[index] = d.vec4f(faded, foodHere, 0);
  });

  const fullScreenTriangle = tgpu.vertexFn({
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
  });

  const drawMap = tgpu.fragmentFn({
    in: { uv: d.vec2f },
    out: d.vec4f,
  })(({ uv }) => {
    "use gpu";
    const position = uv.mul(d.vec2f(W, H));
    const cell = displayLayout.$.cells[cellIndex(position)];
    let color = d.vec3f(0.03, 0.03, 0.05);
    color = color.add(d.vec3f(0.15, 0.3, 0.9).mul(std.saturate(cell.x * 1.5)));
    color = color.add(
      d.vec3f(0.95, 0.45, 0.15).mul(std.saturate(cell.y * 1.5)),
    );
    if (cell.z > 0) {
      color = d.vec3f(0.35, 0.85, 0.3);
    }
    if (std.distance(position, params.$.nest) < params.$.nestRadius) {
      color = d.vec3f(0.6, 0.4, 0.25);
    }
    return d.vec4f(color, 1);
  });

  // One point per ant, positioned straight from the storage buffer.
  const antVertex = tgpu.vertexFn({
    in: { vertexIndex: d.builtin.vertexIndex },
    out: {
      position: d.builtin.position,
      carrying: d.interpolate("flat", d.u32),
    },
  })(({ vertexIndex }) => {
    "use gpu";
    const ant = antsReadonly.$[vertexIndex];
    const clip = d.vec2f(
      (ant.position.x / W) * 2 - 1,
      1 - (ant.position.y / H) * 2,
    );
    return { position: d.vec4f(clip, 0, 1), carrying: ant.carrying };
  });

  const antFragment = tgpu.fragmentFn({
    in: { carrying: d.interpolate("flat", d.u32) },
    out: d.vec4f,
  })(({ carrying }) => {
    "use gpu";
    if (carrying === 1) {
      return d.vec4f(0.6, 1, 0.5, 1);
    }
    return d.vec4f(0.9, 0.9, 0.95, 1);
  });

  const updatePipeline = root.createComputePipeline({ compute: updateAnts });
  const diffusePipeline = root.createComputePipeline({ compute: diffuse });
  const mapPipeline = root.createRenderPipeline({
    vertex: fullScreenTriangle,
    fragment: drawMap,
  });
  const antPipeline = root.createRenderPipeline({
    vertex: antVertex,
    fragment: antFragment,
    primitive: { topology: "point-list" },
  });

  const trailGroups = [0, 1].map((i) =>
    root.createBindGroup(trailLayout, {
      current: trails[i],
      next: trails[1 - i],
    }),
  );
  const displayGroups = [0, 1].map((i) =>
    root.createBindGroup(displayLayout, { cells: trails[i] }),
  );

  let current = 0;

  function reset() {
    for (const trail of trails) {
      trail.write(new Array(W * H).fill(d.vec4f(0, 0, 0, 0)));
    }
    food.write(initialFood());
    delivered.write(0);
    spawn.dispatchThreads(antCount);
    current = 0;
  }

  reset();

  return {
    params,
    brush,
    reset,

    /** How many pieces of food have reached the nest. Reads back from the GPU. */
    delivered: () => delivered.read(),

    frame(context: GPUCanvasContext, deltaTime: number, time: number) {
      params.patch({ deltaTime, time });

      const encoder = root.createCommandEncoder();

      const pass = encoder.beginComputePass();
      updatePipeline
        .with(pass)
        .with(trailGroups[current])
        .dispatchWorkgroups(Math.ceil(antCount / 64));
      diffusePipeline
        .with(pass)
        .with(trailGroups[current])
        .dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(H / 8));
      pass.end();
      current = 1 - current;

      // The map and the ants share one render pass.
      const render = encoder.beginRenderPass({
        colorAttachments: [{ view: context, clearValue: [0, 0, 0, 1] }],
      });
      mapPipeline.with(render).with(displayGroups[current]).draw(3);
      antPipeline.with(render).draw(antCount);
      render.end();

      encoder.submit();
    },

    destroy() {
      params.buffer.destroy();
      brush.buffer.destroy();
      food.buffer.destroy();
      delivered.buffer.destroy();
      antBuffer.destroy();
      for (const trail of trails) trail.destroy();
    },
  };
}

export type AntSimulation = ReturnType<typeof createAntSimulation>;
