"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import type { SessionUser } from "@/lib/types";

import { DetailPage, LibraryView } from "./Library";
import { MoreView } from "./More";
import { MiniPlayer, NowPlayingPanel, PlayerBar } from "./Player";
import { QueueView } from "./Queue";
import { RoomSidebar, RoomsView } from "./Rooms";
import { SearchView } from "./Search";
import { BridgeBanner, Toasts } from "./Status";
import { AppProvider, useApp, type View } from "./store";
import { Ambient, Icon, type IconName, IconButton, SectionTitle } from "./ui";

const DESKTOP = "(min-width: 1024px)";

function useIsDesktop(): boolean | null {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(DESKTOP);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(DESKTOP).matches,
    () => null,
  );
}

const TITLES: Record<Exclude<View["name"], "detail">, string> = {
  home: "Nu spelen",
  rooms: "Kamers",
  search: "Zoeken",
  library: "Bibliotheek",
  queue: "Wachtrij",
  more: "Meer",
};

function Main({ desktop }: { desktop: boolean }) {
  const { view, targetGroup } = useApp();
  if (view.name === "detail") return <DetailPage key={`${view.kind}:${view.id}`} view={view} />;
  return (
    <>
      <h1 className="mb-5 text-2xl font-bold tracking-tight">{view.name === "home" && !desktop ? "Kamers" : TITLES[view.name]}</h1>
      {view.name === "home" &&
        (desktop ? (
          <div className="grid gap-10 xl:grid-cols-[minmax(0,26rem)_1fr]">
            <NowPlayingPanel />
            <div className="min-w-0">
              <SectionTitle>{targetGroup ? `Wachtrij · ${targetGroup.name}` : "Wachtrij"}</SectionTitle>
              <QueueView />
            </div>
          </div>
        ) : (
          <RoomsView />
        ))}
      {view.name === "rooms" && <RoomsView />}
      {view.name === "search" && <SearchView />}
      {view.name === "library" && <LibraryView />}
      {view.name === "queue" && <QueueView />}
      {view.name === "more" && <MoreView />}
    </>
  );
}

function NavButton({ icon, label, active, onClick, vertical }: { icon: IconName; label: string; active: boolean; onClick: () => void; vertical?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={
        vertical
          ? `flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${active ? "text-fg" : "text-muted"}`
          : `flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium ${active ? "bg-surface text-fg" : "text-muted hover:bg-surface hover:text-fg"}`
      }
    >
      <Icon name={icon} size={vertical ? 24 : 20} />
      {label}
    </button>
  );
}

function DesktopShell() {
  const { view, go } = useApp();
  const nav: { name: View["name"]; icon: IconName; label: string }[] = [
    { name: "home", icon: "home", label: "Nu spelen" },
    { name: "search", icon: "search", label: "Zoeken" },
    { name: "library", icon: "library", label: "Bibliotheek" },
    { name: "rooms", icon: "rooms", label: "Kamers" },
    { name: "more", icon: "more", label: "Meer" },
  ];
  return (
    <div className="flex h-dvh flex-col">
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-72 shrink-0 flex-col border-r border-line">
          <div className="px-5 pb-4 pt-6 text-lg font-bold tracking-tight">
            Thuis<span className="text-accent">.</span>
          </div>
          <nav className="space-y-0.5 px-3" aria-label="Hoofdmenu">
            {nav.map((n) => (
              <NavButton key={n.name} icon={n.icon} label={n.label} active={view.name === n.name} onClick={() => go({ name: n.name } as View)} />
            ))}
          </nav>
          <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-2 pb-4">
            <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-muted">Kamers</p>
            <RoomSidebar />
          </div>
        </aside>
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-6xl px-8 py-8">
            <div className="mb-4 empty:hidden">
              <BridgeBanner hideOn={["rooms", "more"]} />
            </div>
            <Main desktop />
          </div>
        </main>
      </div>
      <PlayerBar />
    </div>
  );
}

function MobileShell() {
  const { view, go, now } = useApp();
  const [expanded, setExpanded] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [expanded]);
  const nav: { name: View["name"]; icon: IconName; label: string }[] = [
    { name: "home", icon: "rooms", label: "Kamers" },
    { name: "search", icon: "search", label: "Zoeken" },
    { name: "library", icon: "library", label: "Bibliotheek" },
    { name: "more", icon: "more", label: "Meer" },
  ];
  const current = view.name === "rooms" ? "home" : view.name === "detail" ? null : view.name;
  return (
    <div className="min-h-dvh">
      <main className="px-4 pb-44 pt-5">
        <div className="mb-4 empty:hidden">
          <BridgeBanner hideOn={["home", "rooms", "more"]} />
        </div>
        <Main desktop={false} />
      </main>
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 pt-2 backdrop-blur">
        <MiniPlayer onOpen={() => setExpanded(true)} />
        <nav className="flex" aria-label="Hoofdmenu">
          {nav.map((n) => (
            <NavButton key={n.name} vertical icon={n.icon} label={n.label} active={current === n.name} onClick={() => go({ name: n.name } as View)} />
          ))}
        </nav>
      </div>
      {expanded && (
        <div className="fixed inset-0 isolate z-40 flex flex-col bg-bg" role="dialog" aria-modal="true" aria-label="Speler">
          <Ambient src={now?.art} className="inset-0 opacity-25 dark:opacity-30" />
          <div className="flex items-center justify-between px-2 pt-2">
            <IconButton icon="chevronDown" label="Speler sluiten" onClick={() => setExpanded(false)} />
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setShowQueue(false)}
                className={`min-h-10 rounded-full px-4 text-sm font-medium ${!showQueue ? "bg-surface" : "text-muted"}`}
              >
                Speelt nu
              </button>
              <button
                type="button"
                onClick={() => setShowQueue(true)}
                className={`min-h-10 rounded-full px-4 text-sm font-medium ${showQueue ? "bg-surface" : "text-muted"}`}
              >
                Wachtrij
              </button>
            </div>
            <span className="w-11" />
          </div>
          <div className="safe-bottom flex-1 overflow-y-auto px-6 pb-8 pt-4">
            {showQueue ? <QueueView /> : <NowPlayingPanel />}
          </div>
        </div>
      )}
    </div>
  );
}

function Shell() {
  const desktop = useIsDesktop();
  if (desktop === null) return null;
  return (
    <>
      <Toasts />
      {desktop ? <DesktopShell /> : <MobileShell />}
    </>
  );
}

export function App({ user }: { user: SessionUser }) {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return (
    <AppProvider user={user}>
      <Shell />
    </AppProvider>
  );
}
