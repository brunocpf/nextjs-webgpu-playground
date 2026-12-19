import { d, std, tgpu } from "typegpu";

import { timeAccess } from "@/shaders/accessors";

export const exampleFragment3 = tgpu.fragmentFn({
  in: { uv: d.vec2f },
  out: d.vec4f,
})(({ uv }) => {
  "use gpu";
  const pulse = (std.sin(timeAccess.$ * 2) + 1) * 0.5;
  const green = std.mix(0.2, 1, pulse);
  return d.vec4f(uv.x, green, uv.y, 1);
});
