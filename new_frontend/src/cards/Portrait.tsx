import { useLayoutEffect, useRef } from "react";
import { drawHuman } from "../art/human";

export function Portrait({ look, still = false }: { look: string; still?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const paint = () => {
      ctx.clearRect(0, 0, 36, 36);
      ctx.save();
      ctx.translate(18, 34);
      drawHuman(ctx, look, "down", "stand", 0, performance.now() / 1000);
      ctx.restore();
    };
    paint();
    if (still || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(paint, 100);
    return () => window.clearInterval(timer);
  }, [look, still]);
  return <canvas ref={canvas} className="id-portrait" width={36} height={36} aria-hidden="true" />;
}
