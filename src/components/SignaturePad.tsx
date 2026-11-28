"use client";
import { useEffect, useRef } from "react";
import SignaturePadLib from "signature_pad";

export default function SignaturePad({
  onChange,
  size = "signature",
  hint,
}: {
  onChange: (png: string | null) => void;
  size?: "signature" | "initials";
  hint?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pad = useRef<SignaturePadLib | null>(null);

  useEffect(() => {
    const c = canvas.current!;
    const p = new SignaturePadLib(c, { penColor: "#111", minWidth: 1, maxWidth: 2.5 });
    pad.current = p;
    let lastWidth = 0;
    const resize = () => {
      // Sur mobile, la barre d'adresse qui se masque au défilement déclenche « resize » :
      // on ne réinitialise le cadre (ce qui l'efface) que si sa largeur change vraiment.
      if (c.offsetWidth === lastWidth) return;
      lastWidth = c.offsetWidth;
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
        className={`touch-none rounded-lg border-2 border-dashed bg-white ${size === "initials" ? "h-24 w-48" : "h-48 w-full"}`}
        style={{ borderColor: "var(--line-strong)" }}
      />
      <div className={`flex items-center justify-between gap-3 text-sm ${size === "initials" ? "w-48" : ""}`} style={{ color: "var(--muted)" }}>
        <span>{hint ?? "Signez avec le doigt dans le cadre"}</span>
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
