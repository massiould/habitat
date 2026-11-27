"use client";
import { useEffect, useRef } from "react";
import SignaturePadLib from "signature_pad";

export default function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pad = useRef<SignaturePadLib | null>(null);

  useEffect(() => {
    const c = canvas.current!;
    const p = new SignaturePadLib(c, { penColor: "#111", minWidth: 1, maxWidth: 2.5 });
    pad.current = p;
    const resize = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      c.width = c.offsetWidth * ratio;
      c.height = c.offsetHeight * ratio;
      c.getContext("2d")!.scale(ratio, ratio);
      p.clear();
      onChange(null);
    };
    resize();
    p.addEventListener("endStroke", () => onChange(p.isEmpty() ? null : p.toDataURL("image/png")));
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      p.off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex flex-col gap-2">
      <canvas
        ref={canvas}
        className="h-48 w-full touch-none rounded-lg border-2 border-dashed bg-white"
        style={{ borderColor: "var(--line)" }}
      />
      <div className="flex items-center justify-between text-sm" style={{ color: "var(--muted)" }}>
        <span>Signez avec le doigt dans le cadre</span>
        <button
          type="button"
          className="underline"
          onClick={() => {
            pad.current?.clear();
            onChange(null);
          }}
        >
          Effacer
        </button>
      </div>
    </div>
  );
}
