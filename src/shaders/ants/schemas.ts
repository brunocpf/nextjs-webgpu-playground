import { d } from "typegpu";

export const SIM_WIDTH = 1280;
export const SIM_HEIGHT = 720;

export const Ant = d.struct({
  position: d.vec2f,
  angle: d.f32,
  carrying: d.u32, // 1 while bringing food home
  timer: d.f32, // seconds since the ant last left the nest or found food
});

export const AntParams = d.struct({
  moveSpeed: d.f32, // pixels per second
  turnSpeed: d.f32, // radians per second
  wander: d.f32, // random turning, radians per second
  sensorAngle: d.f32,
  sensorDistance: d.f32,
  depositAmount: d.f32,
  trailFalloff: d.f32, // seconds until a fresh trail is ~37% as strong
  diffuseRate: d.f32,
  decayRate: d.f32,
  deltaTime: d.f32,
  time: d.f32,
  nest: d.vec2f,
  nestRadius: d.f32,
});

// Per cell: x = "home this way" pheromone, y = "food this way" pheromone,
// z = how much food is there (a copy for drawing), w unused.
export const Pheromones = d.arrayOf(d.vec4f, SIM_WIDTH * SIM_HEIGHT);

// Food is taken by many ants at once, so each cell is an atomic counter.
export const Food = d.arrayOf(d.atomic(d.i32), SIM_WIDTH * SIM_HEIGHT);

export const Brush = d.struct({
  position: d.vec2f,
  radius: d.f32,
  down: d.u32,
});

export const FOOD_PER_CELL = 4;

export const defaultParams: d.Infer<typeof AntParams> = {
  moveSpeed: 50,
  turnSpeed: 10,
  wander: 3,
  sensorAngle: Math.PI / 5,
  sensorDistance: 10,
  depositAmount: 2,
  trailFalloff: 12,
  diffuseRate: 2,
  decayRate: 0.06,
  deltaTime: 0,
  time: 0,
  nest: d.vec2f(SIM_WIDTH / 2, SIM_HEIGHT / 2),
  nestRadius: 14,
};
