"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ROLE_LABEL, initials, primaryRole } from "@/lib/access";
import { useApp } from "@/lib/app/store";
import type { Tile } from "@/lib/data/types";
import { Icon, Mark, Wordmark } from "./icons";
import { SyncIndicator } from "./sync";
import { Button, Sheet, Spinner, cx, deviceWord, plural } from "./ui";
import { drafts as draftStore } from "@/lib/device/db";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  tiles: Tile[];
  match?: string[];
}

const FIELD: NavItem[] = [
  { href: "/home/", label: "Home", icon: "home", tiles: [], match: ["/actions"] },
  { href: "/forms/", label: "Forms", icon: "forms", tiles: ["forms", "incident", "my_forms"], match: ["/forms"] },
  { href: "/toolbox/", label: "Toolbox talks", icon: "toolbox", tiles: ["toolbox"] },
  { href: "/library/", label: "Safety library", icon: "library", tiles: ["library", "library_admin"] },
];
const OFFICE: NavItem[] = [{ href: "/records/", label: "Records", icon: "records", tiles: ["records"], match: ["/records"] }];
const ADMIN: NavItem[] = [
  { href: "/admin/people/", label: "People & access", icon: "people", tiles: ["people"] },
  { href: "/admin/projects/", label: "Projects", icon: "building", tiles: ["projects"] },
  { href: "/admin/divisions/", label: "Divisions", icon: "map", tiles: ["projects"] },
  { href: "/admin/topics/", label: "Toolbox topics", icon: "list", tiles: ["library_admin"] },
];

function allowed(item: NavItem, tiles: Tile[]) {
  return item.tiles.length === 0 || item.tiles.some((t) => tiles.includes(t));
}

/** A record opened from Records keeps Records highlighted; opened from Forms or Home, it's under Forms. */
function isActive(item: NavItem, path: string, from: string) {
  const p = path.replace(/\/$/, "") || "/";
  const h = item.href.replace(/\/$/, "");
  if (p.startsWith("/forms/view") && from.startsWith("/records")) return h === "/records";
  if (p === h) return true;
  return (item.match ?? []).some((m) => p.startsWith(m));
}

/** The last section visited before a record view, kept across reloads in this tab. */
function useNavFrom(path: string) {
  const [from, setFrom] = useState(() => {
    try {
      return typeof window === "undefined" ? "" : sessionStorage.getItem("nav-from") ?? "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    if (path.startsWith("/forms/view")) return;
    setFrom(path);
    try {
      sessionStorage.setItem("nav-from", path);
    } catch {}
  }, [path]);
  return from;
}

/** Guards the signed-in area and lays out the phone and desktop chrome. */
export function AppShell({ children }: { children: ReactNode }) {
  const { status } = useApp();
  const router = useRouter();

  useEffect(() => {
    if (status === "signed-out") router.replace("/sign-in/");
  }, [status, router]);

  if (status !== "ready") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-paper">
        <div className="flex flex-col items-center gap-5">
          <Mark size={52} />
          <Spinner className="text-ink-4" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_1fr]">
      <a href="#main" className="sr-only z-[60] rounded-[10px] bg-ink px-4 py-3 font-semibold text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <Sidebar />
      <div className="min-w-0 pb-[calc(var(--nav-h)+var(--safe-bottom)+16px)] lg:pb-0">{children}</div>
      <BottomNav />
      <Toasts />
      <SignOutSheet />
    </div>
  );
}

function Sidebar() {
  const { tiles, me, askSignOut } = useApp();
  const path = usePathname();
  const from = useNavFrom(path);
  const groups: [string, NavItem[]][] = [
    ["Field", FIELD.filter((i) => allowed(i, tiles))],
    ["Office", OFFICE.filter((i) => allowed(i, tiles))],
    ["Admin", ADMIN.filter((i) => allowed(i, tiles))],
  ];
  return (
    <aside className="sticky top-0 hidden h-dvh flex-col border-r border-hair bg-paper lg:flex">
      <div className="flex h-[68px] items-center px-6">
        <Link href="/home/" aria-label="Home">
          <Wordmark />
        </Link>
      </div>
      <nav className="scroll-thin flex-1 overflow-y-auto px-3 pt-2" aria-label="Main">
        {groups.map(([label, items]) =>
          items.length ? (
            <div key={label} className="mb-6">
              <div className="label-mono px-3 pb-2 text-[10.5px]">{label}</div>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const active = isActive(item, path, from);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        className={cx(
                          "relative flex h-10 items-center gap-3 rounded-[10px] px-3 text-[14.5px] font-medium transition-colors",
                          active ? "bg-surface text-ink shadow-[0_0_0_1px_var(--color-hair)]" : "text-ink-2 hover:bg-ink/[0.04] hover:text-ink",
                        )}
                      >
                        {active && <span className="absolute top-2.5 bottom-2.5 -left-3 w-[3px] rounded-r-full bg-accent" />}
                        <Icon name={item.icon} size={20} className={active ? "text-ink" : "text-ink-3"} />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null,
        )}
      </nav>
      <div className="border-t border-hair p-3">
        <div className="mb-2 px-1">
          <SyncIndicator />
        </div>
        {me && (
          <div className="flex items-center gap-3 rounded-[12px] px-2 py-2">
            <Link href="/me/" className="flex min-w-0 flex-1 items-center gap-3 rounded-[10px] hover:opacity-80">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink font-mono text-[12px] font-semibold text-white">{initials(me)}</span>
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold">
                  {me.firstName} {me.lastName}
                </span>
                <span className="block truncate text-[12.5px] text-ink-3">{ROLE_LABEL[primaryRole(me)]}</span>
              </span>
            </Link>
            <button onClick={askSignOut} className="press flex h-11 w-11 items-center justify-center rounded-full text-ink-3 hover:bg-ink/[0.05] hover:text-ink" aria-label="Sign out" title="Sign out">
              <Icon name="signout" size={19} />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

function BottomNav() {
  const { tiles } = useApp();
  const path = usePathname();
  const from = useNavFrom(path);
  // A form gets the whole screen; its own bar has Submit.
  const hidden = path.includes("/forms/fill");
  const items: NavItem[] = [
    FIELD[0],
    ...(tiles.some((t) => ["forms", "incident", "my_forms"].includes(t)) ? [FIELD[1]] : []),
    ...(tiles.includes("records") ? [OFFICE[0]] : []),
    ...(tiles.includes("library") || tiles.includes("library_admin") ? [{ ...FIELD[3], label: "Library" }] : []),
    { href: "/me/", label: "More", icon: "dots", tiles: [], match: ["/me", "/admin", "/toolbox"] },
  ].slice(0, 5);
  if (hidden) return null;
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-hair bg-paper pb-[var(--safe-bottom)] lg:hidden"
    >
      <ul className="mx-auto flex h-[var(--nav-h)] max-w-[560px] items-stretch">
        {items.map((item) => {
          const active = isActive(item, path, from);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cx("press flex h-full flex-col items-center justify-center gap-1 text-[11.5px] font-semibold tracking-[0.01em]", active ? "text-ink" : "text-ink-4")}
              >
                <span className="relative">
                  <Icon name={item.icon} size={25} strokeWidth={active ? 2 : 1.75} />
                </span>
                {item.label}
                <span className={cx("h-[3px] w-5 rounded-full transition-colors", active ? "bg-accent" : "bg-transparent")} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Phone top bar + page container. The page's own H1 is the title; the bar shows it once you scroll past it. */
export function Screen({
  title,
  back,
  actions,
  children,
  wide,
  bleed,
}: {
  title: string;
  back?: string | (() => void);
  actions?: ReactNode;
  children: ReactNode;
  wide?: boolean;
  bleed?: boolean;
  /** Kept for older call sites; the bar title is always hidden on desktop now. */
  hideTitleOnDesktop?: boolean;
}) {
  const router = useRouter();
  const { sync } = useApp();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 64);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const onBack = typeof back === "function" ? back : back ? () => router.push(back) : null;
  // One left edge for every screen: narrow pages keep a reading width but start where wide ones do.
  const width = "max-w-[1400px]";
  return (
    <>
      <header className={cx("sticky top-0 z-20 bg-paper pt-[var(--safe-top)] transition-shadow lg:static lg:pt-0", scrolled && "shadow-[0_1px_0_var(--color-hair)] lg:shadow-none")}>
        <div className={cx("mx-auto flex h-14 w-full items-center gap-2 px-3 lg:h-[68px] lg:px-10", width)}>
          {onBack ? (
            <button onClick={onBack} className="press -ml-0.5 flex h-11 items-center gap-1 rounded-full pr-3 pl-1.5 text-[16px] font-medium text-ink hover:bg-ink/[0.05] lg:-ml-3" aria-label="Back">
              <Icon name="chev-l" size={24} />
              <span className="hidden lg:inline">Back</span>
            </button>
          ) : (
            <Link href="/home/" className="flex h-11 w-11 items-center justify-center lg:hidden" aria-label="Home">
              <Mark size={30} />
            </Link>
          )}
          <div
            aria-hidden={!scrolled}
            className={cx("min-w-0 flex-1 truncate text-[17px] font-semibold tracking-[-0.01em] transition-opacity duration-200 lg:invisible", scrolled ? "opacity-100" : "opacity-0")}
          >
            {title}
          </div>
          <div className="flex items-center gap-1.5">
            {actions}
            <div className="lg:hidden">
              <SyncIndicator compact />
            </div>
          </div>
        </div>
        {!sync.online && (
          <div className="flex min-h-9 items-center justify-center gap-2 bg-ink px-4 py-1.5 text-center text-[13.5px] font-medium text-white lg:hidden" role="status" data-testid="offline-banner">
            <Icon name="cloud-off" size={16} />
            Offline · forms save on this {deviceWord()}
          </div>
        )}
      </header>
      <main id="main" tabIndex={-1} className={cx("mx-auto w-full overflow-x-clip outline-none", bleed ? "" : "px-5 lg:px-10", width, "pb-10")}>
        {wide ? children : <div className="max-w-[880px]">{children}</div>}
      </main>
    </>
  );
}

function SignOutSheet() {
  const { me, signOutAsked, cancelSignOut, signOut, sync } = useApp();
  const [drafts, setDrafts] = useState<number | null>(null);
  const unsent = sync.items.filter((i) => i.status !== "synced").length;
  useEffect(() => {
    if (!signOutAsked) setDrafts(null);
    if (!signOutAsked || !me) return;
    draftStore.list(me.id).then((d) => {
      const n = d.filter((x) => x.state === "editing" && !x.untouched).length;
      setDrafts(n);
      if (n === 0 && unsent === 0) void signOut();
    });
  }, [signOutAsked, me, unsent, signOut]);
  const open = signOutAsked && drafts !== null && (drafts > 0 || unsent > 0);
  return (
    <Sheet
      open={open}
      onClose={cancelSignOut}
      title="Sign out?"
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" block onClick={cancelSignOut}>
            Stay signed in
          </Button>
          <Button size="lg" block variant="danger" onClick={() => void signOut()} data-testid="confirm-sign-out">
            Sign out
          </Button>
        </div>
      }
    >
      <p className="text-[15.5px] leading-relaxed text-ink-2">
        {[drafts ? plural(drafts, "draft") : "", unsent ? `${plural(unsent, "form")} waiting to send` : ""].filter(Boolean).join(" and ")} {(drafts ?? 0) + unsent === 1 ? "stays" : "stay"} on this {deviceWord()}, private to you. {(drafts ?? 0) + unsent === 1 ? "It sends" : "They send"} the next time you sign in here with signal. Anyone else who signs in on this {deviceWord()} won’t see {(drafts ?? 0) + unsent === 1 ? "it" : "them"}.
      </p>
    </Sheet>
  );
}

function Toasts() {
  const { toasts } = useApp();
  // On a form the bottom is the Submit bar, so toasts drop in from the top instead of covering it.
  const top = usePathname().includes("/forms/fill");
  return (
    <div
      className={cx(
        "pointer-events-none fixed inset-x-0 z-[60] flex flex-col items-center gap-2 px-4",
        top ? "top-[calc(var(--safe-top)+64px)]" : "bottom-[calc(var(--nav-h)+var(--safe-bottom)+12px)] lg:bottom-6",
      )}
      aria-live="polite"
    >
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ type: "spring", stiffness: 500, damping: 36 }}
            className="flex min-h-12 max-w-[440px] items-center gap-2.5 rounded-[14px] bg-ink px-4 py-3 text-[15px] font-medium text-white shadow-[var(--shadow-pop)]"
          >
            {t.tone === "ok" && <Icon name="check" size={18} strokeWidth={2.25} className="text-[#7fd6a6]" />}
            {t.tone === "bad" && <Icon name="alert" size={18} className="text-[#ff9b8f]" />}
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export { ROLE_LABEL };
