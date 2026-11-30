"use client";

import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef, useState } from "react";

import { artUrl } from "@/lib/format";

// ---------------------------------------------------------------- iconen (24x24, stroke)
const paths: Record<string, ReactNode> = {
  play: <path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
      <rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  next: (
    <>
      <path d="M5 5v14l10-7z" fill="currentColor" stroke="none" />
      <path d="M18 5v14" strokeWidth="2.2" />
    </>
  ),
  prev: (
    <>
      <path d="M19 5v14L9 12z" fill="currentColor" stroke="none" />
      <path d="M6 5v14" strokeWidth="2.2" />
    </>
  ),
  shuffle: <path d="M3 7h3.5c2 0 3 1 4.2 3l2.6 4c1.2 2 2.2 3 4.2 3H21M3 17h3.5c1.2 0 2-.4 2.7-1.1M14.8 8.1c.7-.7 1.5-1.1 2.7-1.1H21M18 4l3 3-3 3M18 14l3 3-3 3" />,
  repeat: <path d="M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3" />,
  volume: <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />,
  mute: <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5" />,
  search: <path d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15zM21 21l-5.2-5.2" />,
  library: <path d="M4 4v16M9 4v16M14 4.5l5.5 15" />,
  rooms: <path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM12 16.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 7.2v.01" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />,
  queue: <path d="M4 6h12M4 12h12M4 18h7M17 15v6l4-3z" />,
  home: <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  chevronLeft: <path d="M15 6l-6 6 6 6" />,
  chevronRight: <path d="M9 6l6 6-6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  drag: <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth="3" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  unlink: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7M3 3l18 18" />,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  alarm: <path d="M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M4 4l3-2M20 4l-3-2" />,
  sliders: <path d="M4 7h10M18 7h2M4 17h4M12 17h8M16 4v6M10 14v6" />,
  radio: <path d="M4 10h16v10H4zM8 10l9-6M8.5 15.5a1.5 1.5 0 1 0 0-.01M14 14h3M14 17h3" />,
  star: <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z" />,
  speaker: <path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 7h.01" />,
  phone: <path d="M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5zM11 18h2" />,
  laptop: <path d="M5 5h14v10H5zM3 19h18" />,
  info: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01" />,
  wifi: <path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M9 16a4.5 4.5 0 0 1 6 0M12 19.5h.01" />,
  logout: <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />,
  refresh: <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" />,
  music: <path d="M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  group: <path d="M8 3h5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM18 7v11a3 3 0 0 1-3 3H9" />,
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 22, className = "", filled = false }: { name: IconName; size?: number; className?: string; filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {paths[name]}
    </svg>
  );
}

// ---------------------------------------------------------------- knoppen
type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName;
  label: string;
  size?: number;
  active?: boolean;
  variant?: "ghost" | "solid" | "soft";
};

export function IconButton({ icon, label, size = 22, active, variant = "ghost", className = "", ...rest }: IconButtonProps) {
  const base = "inline-flex items-center justify-center rounded-full transition active:scale-95 disabled:opacity-40 disabled:active:scale-100 shrink-0";
  const styles = {
    ghost: `min-h-11 min-w-11 hover:bg-surface ${active ? "text-accent" : "text-fg"}`,
    solid: "h-14 w-14 bg-fg text-bg hover:opacity-90",
    soft: `min-h-11 min-w-11 bg-surface hover:bg-surface-2 ${active ? "text-accent" : "text-fg"}`,
  }[variant];
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active} className={`${base} ${styles} ${className}`} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; icon?: IconName };

export function Button({ variant = "secondary", icon, className = "", children, ...rest }: ButtonProps) {
  const styles = {
    primary: "bg-accent text-accent-fg hover:opacity-90",
    secondary: "bg-surface text-fg hover:bg-surface-2",
    ghost: "text-fg hover:bg-surface",
    danger: "text-danger hover:bg-surface",
  }[variant];
  return (
    <button
      type="button"
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium transition active:scale-[0.98] disabled:opacity-40 ${styles} ${className}`}
      {...rest}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- slider
type SliderProps = {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  disabled?: boolean;
  onChange: (v: number) => void; // tijdens slepen (gethrottled)
  onCommit?: (v: number) => void; // bij loslaten
  className?: string;
  valueText?: (v: number) => string;
};

/** Slider die lokaal meteen meebeweegt en de bridge niet overspoelt. */
export function Slider({ value, min = 0, max = 100, step = 1, label, disabled, onChange, onCommit, className = "", valueText }: SliderProps) {
  const [local, setLocal] = useState<number | null>(null);
  const last = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = local ?? value;
  const pct = ((shown - min) / (max - min)) * 100;

  const send = (v: number) => {
    const now = Date.now();
    if (pending.current) clearTimeout(pending.current);
    if (now - last.current > 180) {
      last.current = now;
      onChange(v);
    } else {
      pending.current = setTimeout(() => {
        last.current = Date.now();
        onChange(v);
      }, 180);
    }
  };

  const finish = () => {
    if (local == null) return;
    if (pending.current) clearTimeout(pending.current);
    (onCommit ?? onChange)(local);
    setLocal(null);
  };

  return (
    <input
      type="range"
      className={`slider ${className}`}
      min={min}
      max={max}
      step={step}
      value={shown}
      disabled={disabled}
      aria-label={label}
      aria-valuetext={valueText ? valueText(shown) : undefined}
      style={{ ["--pct" as string]: `${pct}%` }}
      onChange={(e) => {
        const v = Number(e.target.value);
        setLocal(v);
        if (!onCommit) send(v);
      }}
      onPointerUp={finish}
      onKeyUp={finish}
      onBlur={finish}
      onTouchEnd={finish}
    />
  );
}

// ---------------------------------------------------------------- hoes
type CoverProps = { src: string | null | undefined; alt: string; size?: number | "full"; rounded?: string; className?: string };

export function Cover(props: CoverProps) {
  const url = artUrl(props.src);
  return <CoverImage key={url ?? "leeg"} {...props} url={url} />;
}

function CoverImage({ url, alt, size = 48, rounded = "rounded-md", className = "" }: CoverProps & { url: string | null }) {
  const [failed, setFailed] = useState(false);
  const dims = size === "full" ? { width: "100%", aspectRatio: "1 / 1" } : { width: size, height: size };
  if (!url || failed) {
    return (
      <div style={dims} className={`${rounded} flex shrink-0 items-center justify-center bg-surface-2 text-muted ${className}`} aria-hidden="true">
        <Icon name="music" size={typeof size === "number" ? Math.max(16, size / 3) : 48} />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      style={dims}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`${rounded} shrink-0 bg-surface-2 object-cover ${className}`}
    />
  );
}

/** Zachte gloed van de hoes erachter. Ouder heeft `relative isolate` nodig. */
export function Ambient({ src, className = "", clip = true }: { src: string | null | undefined; className?: string; clip?: boolean }) {
  const url = artUrl(src);
  if (!url) return null;
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute -z-10 ${clip ? "overflow-hidden" : ""} ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="h-full w-full scale-110 object-cover blur-3xl saturate-150" />
    </div>
  );
}

export function Bars({ playing, className = "" }: { playing: boolean; className?: string }) {
  if (!playing) return <span className={`inline-block h-2 w-2 rounded-full bg-surface-2 ${className}`} aria-hidden="true" />;
  return (
    <span className={`bars ${className}`} role="img" aria-label="Speelt">
      <span />
      <span />
      <span />
    </span>
  );
}

// ---------------------------------------------------------------- overige
export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span role="status" aria-label="Laden" className={`inline-block h-5 w-5 animate-spin rounded-full border-2 border-line border-t-accent ${className}`} />
  );
}

export function Empty({ icon = "music", title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-3 rounded-full bg-surface p-4 text-muted">
        <Icon name={icon} size={28} />
      </div>
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 mt-8 flex items-center justify-between first:mt-0">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">{children}</h2>
      {action}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="no-scrollbar flex gap-1 overflow-x-auto">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-medium transition ${value === o.value ? "bg-fg text-bg" : "bg-surface text-fg hover:bg-surface-2"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-40 ${checked ? "bg-accent" : "bg-surface-2"}`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${checked ? "translate-x-6" : "translate-x-1"}`} />
    </button>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Sluiten" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="safe-bottom relative max-h-[85vh] w-full overflow-y-auto rounded-t-3xl bg-bg p-5 shadow-xl sm:max-w-md sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <IconButton icon="close" label="Sluiten" onClick={onClose} />
        </div>
        {children}
      </div>
    </div>
  );
}
