import { d, std, tgpu } from "typegpu";

import {
  mousePosAccess,
  resolutionAccess,
  timeAccess,
} from "@/shaders/accessors";

const background = d.vec4f(0.2, 0.5, 1, 1);
const circleColor = d.vec4f(1, 0.5, 0.2, 1);

export const exampleFragment2 = tgpu.fragmentFn({
  in: { uv: d.vec2f },
  out: d.vec4f,
})(({ uv }) => {
  "use gpu";
  const resolution = resolutionAccess.$;
  const aspect = resolution.x / resolution.y;
  const correctedUv = d.vec2f(uv.x * aspect, uv.y);
  const mouse = d.vec2f(
    mousePosAccess.$.x / resolution.y,
    1 - mousePosAccess.$.y / resolution.y,
  );

  const dist = std.distance(correctedUv, mouse);
  const pulse = (std.sin(timeAccess.$ * 2) + 1) * 0.5;
  const radius = std.mix(0.03, 0.08, pulse);

  const aaWidth = std.fwidth(dist);
  const t = std.smoothstep(radius - aaWidth, radius + aaWidth, dist);
  return std.mix(circleColor, background, t);
});
