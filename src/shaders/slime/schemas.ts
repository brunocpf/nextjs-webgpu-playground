import { d } from "typegpu";

// Size of the simulation grid (not the canvas). The trail map is sampled
// and stretched to whatever size the canvas ends up being.
export const SIM_WIDTH = 1280;
export const SIM_HEIGHT = 720;

export const Agent = d.struct({
  position: d.vec2f,
  angle: d.f32,
});

export const SlimeParams = d.struct({
  moveSpeed: d.f32, // pixels per second
  turnSpeed: d.f32, // radians per second
  sensorAngle: d.f32, // radians between forward and side sensors
  sensorDistance: d.f32, // pixels ahead of the agent
  depositAmount: d.f32, // trail added per second
  diffuseRate: d.f32, // how quickly trails blur into neighbors
  decayRate: d.f32, // how quickly trails fade
  deltaTime: d.f32,
  time: d.f32,
  lowColor: d.vec3f,
  highColor: d.vec3f,
});

// One float per cell: how much "slime" is there.
export const TrailMap = d.arrayOf(d.f32, SIM_WIDTH * SIM_HEIGHT);

export const defaultParams: d.Infer<typeof SlimeParams> = {
  moveSpeed: 60,
  turnSpeed: 12,
  sensorAngle: Math.PI / 4,
  sensorDistance: 12,
  depositAmount: 2.5,
  diffuseRate: 6,
  decayRate: 0.5,
  deltaTime: 0,
  time: 0,
  lowColor: d.vec3f(0.12, 0.35, 0.9),
  highColor: d.vec3f(0.95, 0.98, 1),
};
