"use client";

import { AnimatePresence, motion, useDragControls, useReducedMotion } from "motion/react";
import Link from "next/link";
import { forwardRef, useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

/* ---------- buttons ---------- */

type Variant = "primary" | "accent" | "secondary" | "ghost" | "danger" | "quiet";
type Size = "sm" | "md" | "lg" | "xl";

const VARIANT: Record<Variant, string> = {
  primary:
    "bg-ink text-white hover:bg-[#25272c] [&:disabled:not([aria-busy=true])]:bg-transparent [&:disabled:not([aria-busy=true])]:text-ink-4 [&:disabled:not([aria-busy=true])]:shadow-[inset_0_0_0_1.5px_var(--color-hair-2)] [&:disabled:not([aria-busy=true])]:hover:bg-transparent",
  accent: "bg-accent text-ink hover:bg-accent-2 disabled:bg-accent/40",
  secondary: "bg-surface text-ink shadow-[inset_0_0_0_1.5px_var(--color-hair-2)] hover:shadow-[inset_0_0_0_1.5px_#6f6b62] disabled:text-ink-4",
  ghost: "text-ink hover:bg-ink/[0.05] disabled:text-ink-4",
  quiet: "text-ink-3 hover:text-ink hover:bg-ink/[0.04]",
  danger: "bg-surface text-bad shadow-[inset_0_0_0_1.5px_var(--color-hair-2)] hover:shadow-[inset_0_0_0_1px_var(--color-bad)]",
};
const SIZE: Record<Size, string> = {
  sm: "h-9 px-3.5 text-[14px] gap-1.5 rounded-[10px]",
  md: "h-12 px-5 text-[16px] gap-2 rounded-[12px]",
  lg: "h-14 px-6 text-[17px] gap-2.5 rounded-[14px]",
  xl: "h-16 px-6 text-[18px] gap-3 rounded-[16px]",
};

// cx() doesn't merge, and Tailwind orders same-property utilities by value, so a smaller
// h-/px-/text-[..] passed in className would lose to the size preset. Drop the preset's
// class for any property the caller sets (unprefixed only; responsive variants still stack).
const SIZE_KEYS = ["h-", "px-", "py-", "gap-", "rounded-", "text-["];
function sizeFor(size: Size, className?: string) {
  if (!className) return SIZE[size];
  const own = className.split(/\s+/);
  return SIZE[size]
    .split(" ")
    .filter((c) => !SIZE_KEYS.some((k) => c.startsWith(k) && own.some((o) => o.startsWith(k))))
    .join(" ");
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: string;
  iconRight?: string;
  loading?: boolean;
  block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", icon, iconRight, loading, block, className, children, disabled, ...rest },
  ref,
) {
  const iconSize = size === "sm" ? 18 : size === "xl" ? 24 : 20;
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        "press inline-flex select-none items-center justify-center whitespace-nowrap font-semibold tracking-[-0.01em] disabled:cursor-not-allowed",
        VARIANT[variant],
        sizeFor(size, className),
        block ? "w-full min-w-0 shrink" : "shrink-0",
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={iconSize - 2} /> : icon ? <Icon name={icon} size={iconSize} /> : null}
      {children}
      {iconRight && !loading ? <Icon name={iconRight} size={iconSize} /> : null}
    </button>
  );
});

export function LinkButton({
  href,
  variant = "secondary",
  size = "md",
  icon,
  iconRight,
  block,
  className,
  children,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  icon?: string;
  iconRight?: string;
  block?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const iconSize = size === "sm" ? 18 : size === "xl" ? 24 : 20;
  return (
    <Link
      href={href}
      className={cx(
        "press inline-flex select-none items-center justify-center whitespace-nowrap font-semibold tracking-[-0.01em]",
        VARIANT[variant],
        sizeFor(size, className),
        block ? "w-full min-w-0 shrink" : "shrink-0",
        className,
      )}
    >
      {icon && <Icon name={icon} size={iconSize} />}
      {children}
      {iconRight && <Icon name={iconRight} size={iconSize} />}
    </Link>
  );
}

export function IconButton({ icon, label, className, size = 44, ...rest }: { icon: string; label: string; size?: number } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cx("press inline-flex shrink-0 items-center justify-center rounded-full text-ink hover:bg-ink/[0.06]", className)}
      style={{ width: size, height: size }}
      {...rest}
    >
      <Icon name={icon} size={size >= 44 ? 22 : 20} />
    </button>
  );
}

export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cx("spin", className)} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/* ---------- form controls ---------- */

export function FieldShell({
  label,
  help,
  error,
  required,
  htmlFor,
  children,
  trailing,
  id,
}: {
  label: ReactNode;
  help?: ReactNode;
  error?: string | null;
  required?: boolean;
  htmlFor?: string;
  children: ReactNode;
  trailing?: ReactNode;
  id?: string;
}) {
  return (
    <div className="min-w-0" id={id}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={htmlFor} className="text-[15px] font-medium leading-snug text-ink">
          {label}
          {required && (
            <span className="ml-1 text-accent-ink" aria-hidden="true">
              *
            </span>
          )}
        </label>
        {trailing}
      </div>
      {children}
      {error ? (
        <p id={htmlFor ? `${htmlFor}-msg` : undefined} className="mt-2 flex items-center gap-1.5 text-[14px] font-medium text-bad" role="alert">
          <Icon name="alert" size={16} />
          {error}
        </p>
      ) : help ? (
        <p id={htmlFor ? `${htmlFor}-msg` : undefined} className="mt-2 text-[14px] leading-snug text-ink-3">{help}</p>
      ) : null}
    </div>
  );
}

/** Big tappable single choice. Used for yes/no, radio options and checklist answers. */
export function Segmented<T extends string | boolean>({
  value,
  options,
  onChange,
  name,
  size = "lg",
  tones,
  columns,
  invalid,
}: {
  value: T | null | undefined;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  name: string;
  size?: "md" | "lg";
  tones?: Partial<Record<string, "ok" | "bad" | "neutral">>;
  columns?: number;
  invalid?: boolean;
}) {
  const cols = columns ?? Math.min(options.length, 3);
  return (
    <div
      role="radiogroup"
      aria-label={name}
      aria-invalid={invalid || undefined}
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      onKeyDown={(e) => {
        const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
        if (!(e.key in keys)) return;
        e.preventDefault();
        const i = Math.max(0, options.findIndex((o) => o.value === value));
        const next = options[(i + keys[e.key] + options.length) % options.length];
        onChange(next.value);
        const btns = e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]");
        btns[options.indexOf(next)]?.focus();
      }}
    >
      {options.map((o, idx) => {
        const selected = value === o.value;
        const tone = tones?.[String(o.value)] ?? "neutral";
        const focusable = selected || (value == null && idx === 0) || (!options.some((x) => x.value === value) && idx === 0);
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={focusable ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cx(
              "press flex items-center justify-center rounded-[12px] px-3 text-center font-semibold leading-tight",
              size === "lg" ? "min-h-[52px] text-[16px]" : "min-h-[44px] text-[15px]",
              selected
                ? tone === "ok"
                  ? "bg-ok text-white"
                  : tone === "bad"
                    ? "bg-bad text-white"
                    : "bg-ink text-white"
                : cx("bg-surface text-ink shadow-[inset_0_0_0_1.5px_var(--color-hair-2)] hover:shadow-[inset_0_0_0_1.5px_#6f6b62]", invalid && "shadow-[inset_0_0_0_1px_var(--color-bad)]"),
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Multi choice as wrapping chips with a check. */
export function Chips({
  value,
  options,
  onChange,
  label,
}: {
  value: string[];
  options: { value: string; label: string }[];
  onChange: (v: string[]) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={cx(
              "press inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[15px] font-medium",
              on ? "bg-ink text-white" : "bg-surface text-ink shadow-[inset_0_0_0_1.5px_var(--color-hair-2)] hover:shadow-[inset_0_0_0_1.5px_#6f6b62]",
            )}
          >
            {on && <Icon name="check" size={16} strokeWidth={2.25} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx("relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors duration-200 disabled:opacity-40", checked ? "bg-ink" : "bg-hair-2")}
    >
      <span
        className="absolute top-[3px] left-[3px] h-6 w-6 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,.25)] transition-transform duration-200 ease-[var(--ease-out)]"
        style={{ transform: checked ? "translateX(20px)" : "none" }}
      />
    </button>
  );
}

export function Checkbox({ checked, onChange, label, children }: { checked: boolean; onChange: (v: boolean) => void; label?: string; children?: ReactNode }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="press flex min-h-[48px] w-full items-center gap-3.5 text-left"
    >
      <span
        className={cx(
          "flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[8px] transition-colors",
          checked ? "bg-ink text-white" : "bg-surface shadow-[inset_0_0_0_1.5px_var(--color-hair-2)]",
        )}
      >
        {checked && <Icon name="check" size={18} strokeWidth={2.5} />}
      </span>
      {children}
    </button>
  );
}

/* ---------- status ---------- */

export type Tone = "neutral" | "ok" | "warn" | "bad" | "accent" | "sky";
const TONE: Record<Tone, string> = {
  neutral: "bg-ink/[0.06] text-ink-2",
  ok: "bg-ok-wash text-ok",
  warn: "bg-warn-wash text-warn",
  bad: "bg-bad-wash text-bad",
  accent: "bg-accent-wash text-accent-ink",
  sky: "bg-sky-wash text-sky",
};

export function Pill({ tone = "neutral", children, icon, className }: { tone?: Tone; children: ReactNode; icon?: string; className?: string }) {
  return (
    <span className={cx("inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold whitespace-nowrap", TONE[tone], className)}>
      {icon && <Icon name={icon} size={14} strokeWidth={2} />}
      {children}
    </span>
  );
}

export function Dot({ tone = "neutral", pulse }: { tone?: Tone; pulse?: boolean }) {
  const c = { neutral: "bg-ink-4", ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", accent: "bg-accent", sky: "bg-sky" }[tone];
  return <span className={cx("inline-block h-2 w-2 shrink-0 rounded-full", c, pulse && "pulse-dot")} />;
}

/* ---------- layout ---------- */

export function PageHeader({ title, eyebrow, children, actions }: { title: ReactNode; eyebrow?: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-col gap-4 pb-6 lg:flex-row lg:items-end lg:justify-between lg:pb-8">
      <div className="min-w-0">
        {eyebrow && <div className="label-mono mb-2.5">{eyebrow}</div>}
        <h1 className="text-[30px] leading-[1.08] font-semibold tracking-[-0.025em] text-ink lg:text-[32px]">{title}</h1>
        {children && <div className="mt-2.5 max-w-[62ch] text-[16px] leading-relaxed text-ink-3">{children}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-end justify-between gap-3 pb-3", className)}>
      <h2 className="label-mono">{children}</h2>
      {action}
    </div>
  );
}

export function Empty({ icon = "forms", title, children, action }: { icon?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-ink/[0.05] text-ink-3">
        <Icon name={icon} size={26} />
      </div>
      <p className="text-[17px] font-semibold text-ink">{title}</p>
      {children && <p className="mt-1.5 max-w-[42ch] text-[15px] leading-relaxed text-ink-3">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ---------- sheet: bottom sheet on phones, dialog on desktop ---------- */

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  labelledBy,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  labelledBy?: string;
}) {
  const reduce = useReducedMotion();
  const drag = useDragControls();
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    requestAnimationFrame(() => {
      const p = panel.current;
      (p?.querySelector<HTMLElement>("[data-autofocus]") ?? p?.querySelector<HTMLElement>("input, select, textarea, button"))?.focus({ preventScroll: true });
    });
    return () => {
      html.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
      (opener.current as HTMLElement | null)?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center lg:items-center lg:p-8">
          <motion.div
            className="absolute inset-0 bg-[#141518]/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy ?? (title ? titleId : undefined)}
            className={cx(
              "relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[22px] bg-paper shadow-[var(--shadow-sheet)] landscape:max-lg:max-h-[100dvh] lg:max-h-[86vh] lg:rounded-[20px] lg:shadow-[var(--shadow-pop)]",
              wide ? "lg:max-w-[760px]" : "lg:max-w-[520px]",
            )}
            initial={reduce ? { opacity: 0 } : { y: "100%" }}
            animate={reduce ? { opacity: 1 } : { y: 0 }}
            exit={reduce ? { opacity: 0 } : { y: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 40, mass: 0.9 }}
            drag={reduce ? false : "y"}
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 600) onClose();
            }}
          >
            {/* Grab handle: drag down to close (phones). */}
            <div className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center lg:hidden" onPointerDown={(e) => drag.start(e)} aria-hidden="true">
              <div className="h-1.5 w-10 rounded-full bg-ink/20" />
            </div>
            {title && (
              <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-3 pb-3 lg:px-6 lg:pt-5">
                <h2 id={titleId} className="text-[20px] font-semibold tracking-[-0.02em]">
                  {title}
                </h2>
                <IconButton icon="close" label="Close" onClick={onClose} className="-mr-2" />
              </div>
            )}
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 lg:px-6">{children}</div>
            {footer && <div className="hair-t shrink-0 px-5 pt-3 pb-[max(12px,var(--safe-bottom))] lg:px-6 lg:pb-5">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ---------- formatting helpers ---------- */

/** "phone" on a touch screen, "device" at a desk: for copy about what is kept locally. */
export function deviceWord() {
  if (typeof window === "undefined" || !window.matchMedia) return "phone";
  return window.matchMedia("(pointer: coarse)").matches ? "phone" : "device";
}

/** "1 form", "2 forms". */
export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return d.toLocaleDateString("en-US", opts);
}

export function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function fmtDateTime(iso: string) {
  return `${fmtDate(iso, { month: "short", day: "numeric", year: "numeric" })}, ${fmtTime(iso)}`;
}

export function relTime(ms: number, now = Date.now()) {
  const s = Math.round((now - ms) / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return fmtDate(new Date(ms).toISOString());
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
