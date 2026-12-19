"use client";

import { useCallback, useEffect, useRef } from "react";
import {
  TgpuAccessor,
  TgpuFragmentFn,
  TgpuRenderPipeline,
  TgpuUniform,
  TgpuVertexFn,
  WithBinding,
  d,
} from "typegpu";

import { useGpu } from "@/providers/gpu-provider";

export type Binding<T extends d.AnyWgslData> = [
  TgpuAccessor<T>,
  TgpuUniform<T> | undefined,
];

export type RenderPipelineProps<TBindingData extends Binding<d.AnyWgslData>[]> =
  {
    vertexShader: TgpuVertexFn<
      Record<never, never>,
      {
        uv: d.Vec2f;
      }
    >;

    fragmentShader: TgpuFragmentFn<
      {
        uv: d.Vec2f;
      },
      d.Vec4f
    >;

    bindings?: TBindingData;

    onFrame?: (elapsedTime: number) => void;

    canvasRef?: React.RefObject<HTMLCanvasElement | null>;
  };

export function RenderPipeline<
  TBindingData extends Binding<d.AnyWgslData>[] = [],
>({
  vertexShader,
  fragmentShader,
  bindings,
  onFrame,
  canvasRef: externalCanvasRef,
  ...rest
}: RenderPipelineProps<TBindingData> &
  React.DetailedHTMLProps<
    React.CanvasHTMLAttributes<HTMLCanvasElement>,
    HTMLCanvasElement
  >) {
  const { root, error } = useGpu();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pipelineRef = useRef<TgpuRenderPipeline<d.Vec4f>>(null);
  const contextRef = useRef<GPUCanvasContext>(null);

  // Redraw canvas
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const pipeline = pipelineRef.current;

    if (!root || !canvas || !pipeline) return;

    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const pixelHeight = Math.max(1, Math.floor(canvas.clientHeight * dpr));

    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }

    // root.configureContext replaces getContext("webgpu") + context.configure
    contextRef.current ??= root.configureContext({
      canvas,
      alphaMode: "premultiplied",
    });

    pipeline
      .withColorAttachment({
        view: contextRef.current,
        clearValue: [0, 0, 0, 1],
      })
      .draw(6);
  }, [root]);

  // Create pipeline
  useEffect(() => {
    if (!root) return;

    let boundRoot: WithBinding = root;

    if (bindings) {
      for (const [accessor, uniform] of bindings) {
        if (!uniform) continue;

        boundRoot = boundRoot.with(accessor, uniform);
      }
    }

    try {
      pipelineRef.current = boundRoot.createRenderPipeline({
        vertex: vertexShader,
        fragment: fragmentShader,
      });
    } catch (error) {
      console.error("Error creating pipeline:", error);
    }
  }, [fragmentShader, redraw, root, vertexShader, bindings]);

  // Animation loop
  useEffect(() => {
    const startTime = performance.now();

    let animationFrameId: number;

    const render = () => {
      const currentTime = performance.now();
      const elapsedTime = (currentTime - startTime) / 1000;
      onFrame?.(elapsedTime);

      redraw();

      animationFrameId = requestAnimationFrame(render);
    };

    animationFrameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [onFrame, redraw]);

  if (error) {
    return (
      <div className={rest.className}>Error initializing WebGPU: {error}</div>
    );
  }

  if (!root) {
    return <div className={rest.className}>Initializing WebGPU...</div>;
  }

  return (
    <canvas
      {...rest}
      ref={(el) => {
        canvasRef.current = el;
        if (externalCanvasRef) {
          externalCanvasRef.current = el;
        }
      }}
      onClick={(e) => {
        rest.onClick?.(e);
        redraw();
      }}
    />
  );
}
