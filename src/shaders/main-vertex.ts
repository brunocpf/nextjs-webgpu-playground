import { d, tgpu } from "typegpu";

// Two triangles covering the whole canvas. Declared with tgpu.const so it
// becomes a WGSL constant that can be indexed with a runtime value.
const positions = tgpu.const(d.arrayOf(d.vec2f, 6), [
  d.vec2f(-1, 1),
  d.vec2f(-1, -1),
  d.vec2f(1, -1),
  d.vec2f(-1, 1),
  d.vec2f(1, -1),
  d.vec2f(1, 1),
]);

export const mainVertex = tgpu.vertexFn({
  in: { vertexIndex: d.builtin.vertexIndex },
  out: { outPos: d.builtin.position, uv: d.vec2f },
})(({ vertexIndex }) => {
  "use gpu";
  const pos = positions.$[vertexIndex];
  return {
    outPos: d.vec4f(pos, 0, 1),
    uv: pos.add(1).mul(0.5),
  };
});
