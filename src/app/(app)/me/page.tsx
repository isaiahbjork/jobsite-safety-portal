"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Meta, useConfirm } from "@/components/admin/kit";
import { Icon } from "@/components/icons";
import { Screen } from "@/components/shell";
import { OutboxSheet } from "@/components/sync";
import { Button, Pill, Sheet, cx, relTime } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/access";
import { useApp } from "@/lib/app/store";
import { BACKEND } from "@/lib/data";
import type { Tile } from "@/lib/data/types";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const LINKS: { href: string; label: string; icon: string; tiles: Tile[]; meta: string }[] = [
  { href: "/toolbox/", label: "Toolbox talks", icon: "toolbox", tiles: ["toolbox"], meta: "Topic library" },
  { href: "/forms/?tab=mine", label: "My forms", icon: "history", tiles: ["my_forms"], meta: "Drafts and submitted" },
  { href: "/library/", label: "Safety library", icon: "library", tiles: ["library", "library_admin"], meta: "Manual, SDS, policies" },
  { href: "/records/", label: "Records", icon: "records", tiles: ["records"], meta: "Search and download" },
];
const ADMIN: { href: string; label: string; icon: string; tiles: Tile[]; meta: string }[] = [
  { href: "/admin/people/", label: "People & access", icon: "people", tiles: ["people"], meta: "Roles, access, projects" },
  { href: "/admin/projects/", label: "Projects", icon: "building", tiles: ["projects"], meta: "Jobs, crews, GPS" },
  { href: "/admin/divisions/", label: "Divisions", icon: "map", tiles: ["projects"], meta: "Groups and managers" },
  { href: "/admin/topics/", label: "Toolbox topics", icon: "list", tiles: ["library_admin"], meta: "Edit the talk library" },
  { href: "/library/?manage=1", label: "Manage library", icon: "upload", tiles: ["library_admin"], meta: "Upload and replace" },
];

export default function MePage() {
  const { me, dir, tiles, askSignOut, sync, adapter } = useApp();
  const [outbox, setOutbox] = useState(false);
  const [install, setInstall] = useState(false);
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState(false);
  const confirm = useConfirm();

  useEffect(() => {
    setStandalone(window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    const on = (e: Event) => {
      e.preventDefault();
      setPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", on);
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);

  if (!me) return null;
  const division = dir?.divisions.find((d) => d.id === me.divisionId);
  const allowed = (l: { tiles: Tile[] }) => l.tiles.some((t) => tiles.includes(t));
  const links = LINKS.filter(allowed);
  const admin = ADMIN.filter(allowed);
  const waiting = sync.pending + sync.syncing + sync.failed;

  async function installNow() {
    if (prompt) {
      await prompt.prompt();
      setPrompt(null);
    } else setInstall(true);
  }

  function resetData() {
    confirm.ask(
      "Reset sample data?",
      <>This puts the sample company back to its starting state on this browser: people, projects, records and the library. Drafts on this phone are kept. You’ll be signed out.</>,
      "Reset",
      async () => {
        await adapter?.resetTestData?.();
        window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/sign-in/`);
      },
    );
  }

  return (
    <Screen title="More">
      <section className="flex items-center gap-4 pt-3 pb-6">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-ink font-mono text-[18px] font-semibold text-white" aria-hidden="true">
          {me.firstName[0]}
          {me.lastName[0]}
        </span>
        <div className="min-w-0">
          <h1 className="truncate text-[26px] leading-tight font-semibold tracking-[-0.02em]">
            {me.firstName} {me.lastName}
          </h1>
          <p className="truncate text-[15px] text-ink-3">{me.title}</p>
        </div>
      </section>
      <dl className="divide-y divide-hair border-y border-hair">
        <Meta label="Employee number">
          <span className="font-mono">{me.employeeNumber}</span>
        </Meta>
        <Meta label="Roles">
          <span className="flex flex-wrap justify-end gap-1">
            {me.roles.map((r) => (
              <Pill key={r} tone={r === "admin" ? "accent" : "neutral"}>
                {ROLE_LABEL[r]}
              </Pill>
            ))}
          </span>
        </Meta>
        <Meta label="Division">{division?.name ?? "Company-wide"}</Meta>
        <Meta label="Email">
          <span className="break-all">{me.email}</span>
        </Meta>
      </dl>

      <button onClick={() => setOutbox(true)} className="mt-8 flex min-h-[64px] w-full items-center gap-3.5 border-y border-hair py-3 text-left" data-testid="me-sync">
        <span className={cx("flex h-10 w-10 items-center justify-center rounded-full", !sync.online ? "bg-warn-wash text-warn" : sync.failed ? "bg-bad-wash text-bad" : waiting ? "bg-sky-wash text-sky" : "bg-ok-wash text-ok")}>
          <Icon name={!sync.online ? "cloud-off" : sync.failed ? "alert" : waiting ? "cloud-up" : "cloud-check"} size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-semibold">{!sync.online ? "Offline" : waiting ? `${waiting} waiting to sync` : "Everything synced"}</span>
          <span className="block text-[13.5px] text-ink-3">{sync.lastSyncedAt ? `Last sync ${relTime(sync.lastSyncedAt)}` : "Forms send themselves when there’s signal"}</span>
        </span>
        <Icon name="chev-r" size={20} className="text-ink-4" />
      </button>

      {links.length > 0 && <LinkGroup title="Go to" links={links} />}
      {admin.length > 0 && <LinkGroup title="Admin" links={admin} />}

      <section className="mt-9">
        <h2 className="label-mono pb-2">This device</h2>
        <ul className="divide-y divide-hair border-y border-hair">
          {!standalone && (
            <li>
              <button onClick={installNow} className="flex min-h-[64px] w-full items-center gap-3.5 py-3 text-left" data-testid="install-app">
                <Icon name="install" size={22} className="text-ink-2" />
                <span className="flex-1">
                  <span className="block text-[16px] font-semibold">Install the app</span>
                  <span className="block text-[13.5px] text-ink-3">Opens full screen from your home screen and works offline</span>
                </span>
                <Icon name="chev-r" size={20} className="text-ink-4" />
              </button>
            </li>
          )}
          {BACKEND === "local" && (
            <li>
              <button onClick={resetData} className="flex min-h-[64px] w-full items-center gap-3.5 py-3 text-left" data-testid="reset-data">
                <Icon name="refresh" size={22} className="text-ink-2" />
                <span className="flex-1">
                  <span className="block text-[16px] font-semibold">Reset sample data</span>
                  <span className="block text-[13.5px] text-ink-3">Sample company · test data stored in this browser</span>
                </span>
              </button>
            </li>
          )}
          <li>
            <button onClick={askSignOut} className="flex min-h-[64px] w-full items-center gap-3.5 py-3 text-left text-bad" data-testid="sign-out">
              <Icon name="signout" size={22} />
              <span className="text-[16px] font-semibold">Sign out</span>
            </button>
          </li>
        </ul>
      </section>

      <OutboxSheet open={outbox} onClose={() => setOutbox(false)} />
      <Sheet open={install} onClose={() => setInstall(false)} title="Install Halvard Field">
        <ol className="space-y-5 pb-3">
          {[
            ["share", "In Safari, tap the Share button", "The square with an arrow, at the bottom of the screen."],
            ["plus", "Choose Add to Home Screen", "Scroll the share sheet if you don’t see it."],
            ["check", "Tap Add", "Halvard Field opens from its icon, full screen, and keeps working without signal."],
          ].map(([icon, title, body], i) => (
            <li key={i} className="flex gap-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink/[0.05] text-ink">
                <Icon name={icon} size={20} />
              </span>
              <span>
                <span className="block text-[16px] font-semibold">
                  {i + 1}. {title}
                </span>
                <span className="block text-[14.5px] leading-snug text-ink-3">{body}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="border-t border-hair pt-4 text-[14px] text-ink-3">On Android and desktop Chrome, use Install app in the browser menu.</p>
        <Button block size="lg" className="mt-4" onClick={() => setInstall(false)}>
          Got it
        </Button>
      </Sheet>
      {confirm.node}
    </Screen>
  );
}

function LinkGroup({ title, links }: { title: string; links: { href: string; label: string; icon: string; meta: string }[] }) {
  return (
    <section className="mt-9">
      <h2 className="label-mono pb-2">{title}</h2>
      <ul className="divide-y divide-hair border-y border-hair">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="flex min-h-[64px] items-center gap-3.5 py-3">
              <Icon name={l.icon} size={22} className="text-ink-2" />
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-semibold">{l.label}</span>
                <span className="block text-[13.5px] text-ink-3">{l.meta}</span>
              </span>
              <Icon name="chev-r" size={20} className="text-ink-4" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
