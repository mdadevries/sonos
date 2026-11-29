"use client";

import { useState } from "react";

import { useApp } from "./store";
import { Button, Icon } from "./ui";

export function BridgeBanner({ hideOn = [] }: { hideOn?: string[] }) {
  const { bridgeStatus, bridgeMessage, refreshBridge, view } = useApp();
  const [hidden, setHidden] = useState(false);
  // op pagina's die zelf al de offline-uitleg tonen is de banner dubbel
  if (bridgeStatus !== "offline" || hidden || hideOn.includes(view.name)) return null;
  return (
    <div role="status" className="flex items-start gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-sm">
      <Icon name="wifi" size={20} className="mt-0.5 shrink-0 text-accent" />
      <p className="flex-1">
        <span className="font-medium">Sonos-bridge offline.</span> Spotify werkt nog. Groepen en volume per speaker zijn tijdelijk niet beschikbaar.
        {bridgeMessage && <span className="mt-0.5 block text-xs text-muted">{bridgeMessage}</span>}
      </p>
      <button type="button" onClick={() => void refreshBridge()} className="min-h-9 shrink-0 rounded-full px-3 text-xs font-medium hover:bg-bg/50">
        Opnieuw
      </button>
      <button type="button" aria-label="Verbergen" onClick={() => setHidden(true)} className="min-h-9 min-w-9 shrink-0 rounded-full hover:bg-bg/50">
        <Icon name="close" size={16} className="mx-auto" />
      </button>
    </div>
  );
}

export function BridgeOffline() {
  const { refreshBridge, bridgeMessage } = useApp();
  return (
    <div className="mx-auto max-w-md py-12 text-center">
      <div className="mx-auto mb-4 w-fit rounded-full bg-surface p-4 text-muted">
        <Icon name="wifi" size={28} />
      </div>
      <h2 className="font-semibold">De Sonos-bridge thuis is niet bereikbaar</h2>
      <p className="mt-2 text-sm text-muted">
        Spotify werkt nog (zoeken, afspelen op je telefoon of laptop). Kamers, groepen en volume per speaker komen terug zodra de bridge weer online is.
      </p>
      {bridgeMessage && <p className="mt-3 rounded-xl bg-surface px-3 py-2 text-left font-mono text-xs text-muted">{bridgeMessage}</p>}
      <p className="mt-3 text-xs text-muted">Check thuis: staat de Pi/laptop aan? Draait de tunnel? (README → Debuggen)</p>
      <Button className="mt-5" icon="refresh" onClick={() => void refreshBridge()}>
        Opnieuw proberen
      </Button>
    </div>
  );
}

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl px-4 py-3 text-sm shadow-lg ${t.kind === "error" ? "bg-fg text-bg" : "bg-surface text-fg"}`}
        >
          <Icon name={t.kind === "error" ? "info" : "check"} size={18} className="mt-0.5 shrink-0" />
          <p className="flex-1">{t.message}</p>
          <button type="button" aria-label="Sluiten" onClick={() => dismissToast(t.id)} className="-m-1 p-1 opacity-70 hover:opacity-100">
            <Icon name="close" size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Uitleg op plekken die alleen met de bridge werken. */
export function BridgeOnly({ what, children }: { what: string; children: React.ReactNode }) {
  const { mode } = useApp();
  if (mode === "bridge") return <>{children}</>;
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-line p-4 text-sm">
      <Icon name="laptop" size={20} className="mt-0.5 shrink-0 text-muted" />
      <p>
        <span className="font-medium">Alleen met de bridge: {what.charAt(0).toLowerCase() + what.slice(1)}.</span>{" "}
        <span className="text-muted">De app loopt nu via de Sonos-cloud. Staat je MacBook (of Pi) thuis aan, dan komt dit vanzelf terug.</span>
      </p>
    </div>
  );
}

export function ModeNote() {
  const { mode, bridgeStatus } = useApp();
  if (mode !== "cloud" || bridgeStatus !== "online") return null;
  return (
    <p className="mb-4 flex items-center gap-2 rounded-2xl bg-surface px-4 py-3 text-sm text-muted">
      <Icon name="info" size={18} className="shrink-0" />
      Via de Sonos-cloud: kamers, volume en afspelen werken. Voor Spotify op Sonos, de wachtrij en EQ moet de bridge aan staan.
    </p>
  );
}
