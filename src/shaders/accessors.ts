import { d, tgpu } from "typegpu";

export const timeAccess = tgpu.accessor(d.f32);
export const resolutionAccess = tgpu.accessor(d.vec2f);
export const mousePosAccess = tgpu.accessor(d.vec2f);
