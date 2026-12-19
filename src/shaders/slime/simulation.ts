import { randf } from "@typegpu/noise";
import { type TgpuRoot, d, std, tgpu } from "typegpu";

import {
  Agent,
  SIM_HEIGHT,
  SIM_WIDTH,
  SlimeParams,
  TrailMap,
  defaultParams,
} from "./schemas";

const W = SIM_WIDTH;
const H = SIM_HEIGHT;

// The agents read and write the trail map, then a diffuse pass reads it and
// writes a blurred, faded copy. Two buffers that swap roles every frame, so a
// bind group layout describes the shape and two bind groups provide each order.
const trailLayout = tgpu.bindGroupLayout({
  current: { storage: TrailMap, access: "mutable" },
  next: { storage: TrailMap, access: "mutable" },
});

const displayLayout = tgpu.bindGroupLayout({
  trail: { storage: TrailMap },
});

export function createSlimeSimulation(root: TgpuRoot, agentCount = 250_000) {
  const params = root.createUniform(SlimeParams, defaultParams);
  const agents = root.createMutable(d.arrayOf(Agent, agentCount));
  const trails = [0, 1].map(() =>
    root.createBuffer(TrailMap).$usage("storage"),
  );

  const trailIndex = (cell: d.v2i) => {
    "use gpu";
    return d.u32(cell.y) * W + d.u32(cell.x);
  };

  // Spawn every agent in a circle, facing its center.
  const spawnAgents = root.createGuardedComputePipeline((i) => {
    "use gpu";
    randf.seed(d.f32(i) / agentCount + 0.123);
    const center = d.vec2f(W / 2, H / 2);
    const position = center.add(randf.inUnitCircle().mul(H * 0.4));
    const toCenter = center.sub(position);
    agents.$[i] = Agent({
      position,
      angle: std.atan2(toCenter.y, toCenter.x),
    });
  });

  // How much trail is under a sensor placed `sensorDistance` ahead, rotated by `angle`.
  const sense = (position: d.v2f, angle: number) => {
    "use gpu";
    const dir = d.vec2f(std.cos(angle), std.sin(angle));
    const sensorPos = position.add(dir.mul(params.$.sensorDistance));
    const cell = std.clamp(
      d.vec2i(sensorPos),
      d.vec2i(0, 0),
      d.vec2i(W - 1, H - 1),
    );
    return trailLayout.$.current[trailIndex(cell)];
  };

  const updateAgents = root.createGuardedComputePipeline((i) => {
    "use gpu";
    const position = agents.$[i].position;
    let angle = agents.$[i].angle;

    randf.seed2(d.vec2f(d.f32(i) / agentCount, params.$.time));
    const random = randf.sample();

    const forward = sense(position, angle);
    const left = sense(position, angle + params.$.sensorAngle);
    const right = sense(position, angle - params.$.sensorAngle);
    const turn = params.$.turnSpeed * params.$.deltaTime;

    if (forward < left && forward < right) {
      // Both sides look better than straight ahead: pick one at random.
      angle += (random - 0.5) * 2 * turn;
    } else if (right > left && right > forward) {
      angle -= random * turn;
    } else if (left > right && left > forward) {
      angle += random * turn;
    }
    // Otherwise, forward is strongest (or it's a tie): keep going.

    const dir = d.vec2f(std.cos(angle), std.sin(angle));
    let newPos = position.add(dir.mul(params.$.moveSpeed * params.$.deltaTime));

    // Bounce off the edges in a random direction.
    if (newPos.x < 0 || newPos.x >= W || newPos.y < 0 || newPos.y >= H) {
      newPos = std.clamp(newPos, d.vec2f(0, 0), d.vec2f(W - 1, H - 1));
      angle = random * 2 * Math.PI;
    }

    agents.$[i] = Agent({ position: newPos, angle });

    // Leave some slime behind. Many agents can hit the same cell in the same
    // frame; without atomics some deposits get lost, which is fine here.
    const index = trailIndex(d.vec2i(newPos));
    trailLayout.$.current[index] = std.min(
      1,
      trailLayout.$.current[index] +
        params.$.depositAmount * params.$.deltaTime,
    );
  });

  // 3x3 box blur, blended in over time, then faded.
  const diffuse = root.createGuardedComputePipeline((x, y) => {
    "use gpu";
    let sum = d.f32(0);
    for (const offsetY of tgpu.unroll([-1, 0, 1])) {
      for (const offsetX of tgpu.unroll([-1, 0, 1])) {
        const cell = std.clamp(
          d.vec2i(d.i32(x) + offsetX, d.i32(y) + offsetY),
          d.vec2i(0, 0),
          d.vec2i(W - 1, H - 1),
        );
        sum += trailLayout.$.current[trailIndex(cell)];
      }
    }

    const index = y * W + x;
    const original = trailLayout.$.current[index];
    const blurred = std.mix(
      original,
      sum / 9,
      std.saturate(params.$.diffuseRate * params.$.deltaTime),
    );
    trailLayout.$.next[index] = std.max(
      0,
      blurred - params.$.decayRate * params.$.deltaTime,
    );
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

  const colorize = tgpu.fragmentFn({
    in: { uv: d.vec2f },
    out: d.vec4f,
  })(({ uv }) => {
    "use gpu";
    const cell = std.clamp(
      d.vec2i(uv.mul(d.vec2f(W, H))),
      d.vec2i(0, 0),
      d.vec2i(W - 1, H - 1),
    );
    const value = displayLayout.$.trail[trailIndex(cell)];
    const background = d.vec3f(0.02, 0.02, 0.04);
    const low = std.mix(background, params.$.lowColor, std.saturate(value * 2));
    const color = std.mix(low, params.$.highColor, std.saturate(value * 2 - 1));
    return d.vec4f(color, 1);
  });

  const renderPipeline = root.createRenderPipeline({
    vertex: fullScreenTriangle,
    fragment: colorize,
  });

  const trailGroups = [0, 1].map((i) =>
    root.createBindGroup(trailLayout, {
      current: trails[i],
      next: trails[1 - i],
    }),
  );
  const displayGroups = [0, 1].map((i) =>
    root.createBindGroup(displayLayout, { trail: trails[i] }),
  );

  let current = 0;

  function reset() {
    for (const trail of trails) {
      trail.write(new Float32Array(W * H));
    }
    spawnAgents.dispatchThreads(agentCount);
    current = 0;
  }

  reset();

  return {
    params,

    reset,

    step(deltaTime: number, time: number) {
      params.patch({ deltaTime, time });
      updateAgents.with(trailGroups[current]).dispatchThreads(agentCount);
      diffuse.with(trailGroups[current]).dispatchThreads(W, H);
      current = 1 - current;
    },

    draw(context: GPUCanvasContext) {
      renderPipeline
        .with(displayGroups[current])
        .withColorAttachment({ view: context, clearValue: [0, 0, 0, 1] })
        .draw(3);
    },

    destroy() {
      params.buffer.destroy();
      agents.buffer.destroy();
      for (const trail of trails) trail.destroy();
    },
  };
}

export type SlimeSimulation = ReturnType<typeof createSlimeSimulation>;
