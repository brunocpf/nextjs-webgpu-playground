import { d, tgpu } from "typegpu";

export const exampleFragment1 = tgpu.fragmentFn({
  in: { uv: d.vec2f },
  out: d.vec4f,
})(({ uv }) => {
  "use gpu";
  return d.vec4f(uv.x, uv.y, 0, 1);
});
