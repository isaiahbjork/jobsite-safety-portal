"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Signature, Stroke } from "@/lib/data/types";
import { Icon } from "../icons";
import { cx } from "../ui";

const W = 600;
const H = 400;

/** Draws strokes with a pressure-free, velocity-smoothed line. Used by the pad and for stored signatures. */
function paint(ctx: CanvasRenderingContext2D, strokes: Stroke[], scale: number) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#141518";
  for (const s of strokes) {
    const pts = s.points;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0][0] * scale, pts[0][1] * scale, 1.6 * scale, 0, Math.PI * 2);
      ctx.fillStyle = "#141518";
      ctx.fill();
      continue;
    }
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0, t0] = pts[i - 1];
      const [x1, y1, t1] = pts[i];
      const v = Math.hypot(x1 - x0, y1 - y0) / Math.max(1, t1 - t0);
      ctx.lineWidth = Math.max(1.4, 3.4 - v * 1.1) * scale;
      ctx.beginPath();
      ctx.moveTo(x0 * scale, y0 * scale);
      ctx.lineTo(x1 * scale, y1 * scale);
      ctx.stroke();
    }
  }
}

/** Renders the strokes cropped to the ink (2x), so a stored signature fills its slot in lists and the PDF. */
export function strokesToPng(strokes: Stroke[]) {
  const pts = strokes.flatMap((s) => s.points);
  if (!pts.length) return "";
  const pad = 10;
  const x0 = Math.max(0, Math.min(...pts.map((p) => p[0])) - pad);
  const y0 = Math.max(0, Math.min(...pts.map((p) => p[1])) - pad);
  const x1 = Math.min(W, Math.max(...pts.map((p) => p[0])) + pad);
  const y1 = Math.min(H, Math.max(...pts.map((p) => p[1])) + pad);
  const scale = 2;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round((x1 - x0) * scale));
  c.height = Math.max(1, Math.round((y1 - y0) * scale));
  const ctx = c.getContext("2d")!;
  ctx.translate(-x0 * scale, -y0 * scale);
  paint(ctx, strokes, scale);
  return c.toDataURL("image/png");
}

export function SignaturePad({ onChange, label }: { onChange: (strokes: Stroke[]) => void; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const drawing = useRef<Stroke | null>(null);
  const [empty, setEmpty] = useState(true);

  const redraw = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = c.getBoundingClientRect();
    if (c.width !== Math.round(rect.width * dpr)) {
      c.width = Math.round(rect.width * dpr);
      c.height = Math.round(rect.height * dpr);
    }
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    paint(ctx, strokes.current, c.width / W);
  }, []);

  useEffect(() => {
    redraw();
    const ro = new ResizeObserver(redraw);
    if (canvas.current) ro.observe(canvas.current);
    return () => ro.disconnect();
  }, [redraw]);

  function point(e: React.PointerEvent<HTMLCanvasElement>): [number, number, number] {
    const rect = e.currentTarget.getBoundingClientRect();
    return [+(((e.clientX - rect.left) / rect.width) * W).toFixed(1), +(((e.clientY - rect.top) / rect.height) * H).toFixed(1), Math.round(e.timeStamp)];
  }

  return (
    <div className="relative">
      {/* The canvas and its overlays share one box, so "Sign here" and the line stay on the pad at any width.
          In a short landscape viewport the pad is sized by height and stays clear of the sheet's footer. */}
      <div className="relative mx-auto w-full max-w-[calc(52dvh*1.5)] landscape:max-lg:max-w-none">
        <canvas
          ref={canvas}
          aria-label={label}
          role="img"
          data-testid="signature-pad"
          className="block aspect-[3/2] w-full touch-none rounded-[14px] bg-surface shadow-[inset_0_0_0_1px_var(--color-hair-2)]"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = { points: [point(e)] };
            strokes.current.push(drawing.current);
            redraw();
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
            for (const ev of events) {
              const rect = e.currentTarget.getBoundingClientRect();
              drawing.current.points.push([+(((ev.clientX - rect.left) / rect.width) * W).toFixed(1), +(((ev.clientY - rect.top) / rect.height) * H).toFixed(1), Math.round(ev.timeStamp)]);
            }
            redraw();
          }}
          onPointerUp={() => {
            if (!drawing.current) return;
            drawing.current = null;
            setEmpty(false);
            onChange(structuredClone(strokes.current));
          }}
          onPointerCancel={() => (drawing.current = null)}
        />
        <div className="pointer-events-none absolute right-6 bottom-[22%] left-6 flex items-end gap-2">
          <span className="text-[20px] leading-none text-ink-4">×</span>
          <span className="mb-[3px] h-px flex-1 bg-hair-2" />
        </div>
        {empty && <span className="pointer-events-none absolute top-4 left-5 text-[14px] text-ink-4">Sign here</span>}
      </div>
      <div className="mt-2 flex justify-end landscape:max-lg:absolute landscape:max-lg:top-1 landscape:max-lg:right-1 landscape:max-lg:mt-0">
        <button
          type="button"
          className={cx("press inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-ink-3 hover:bg-ink/[0.05] hover:text-ink", empty && "invisible")}
          onClick={() => {
            strokes.current = [];
            setEmpty(true);
            redraw();
            onChange([]);
          }}
        >
          <Icon name="refresh" size={17} /> Clear
        </button>
      </div>
    </div>
  );
}

/** A stored signature: the captured image, or the typed name for records imported without one. */
export function SignatureImage({ sig, className }: { sig: Pick<Signature, "image" | "signerName" | "valid">; className?: string }) {
  if (sig.image) return <img src={sig.image} alt={`Signature of ${sig.signerName}`} className={cx("h-14 w-auto max-w-full object-contain", !sig.valid && "opacity-35", className)} />;
  return (
    <span
      className={cx("inline-block whitespace-nowrap font-[cursive] text-[22px] leading-[56px] italic tracking-[-0.01em] text-ink", !sig.valid && "opacity-35", className)}
      style={{ fontFamily: '"Snell Roundhand", "Segoe Script", "Brush Script MT", cursive' }}
      aria-label={`Signature of ${sig.signerName}`}
    >
      {sig.signerName}
    </span>
  );
}
