"use client";

// Every corrective action assigned to the signed-in person, at any role. Foremen and employees don't have Records,
// so this is where they find all of their own actions, not just the five on their home.

import { useEffect, useState } from "react";
import { ActionRow, ActionSheet, sortActions } from "@/components/actions";
import { Screen } from "@/components/shell";
import { Empty } from "@/components/ui";
import { useApp } from "@/lib/app/store";
import type { CorrectiveAction } from "@/lib/data/types";

export default function MyActionsPage() {
  const { me, adapter, syncTick } = useApp();
  const [list, setList] = useState<CorrectiveAction[] | null>(null);
  const [open, setOpen] = useState<CorrectiveAction | null>(null);

  useEffect(() => {
    if (!adapter || !me) return;
    adapter
      .listActions({ ownerIds: [me.id] })
      .then((r) => setList(sortActions(r.filter((a) => a.ownerId === me.id))))
      .catch(() => setList([]));
  }, [adapter, me, syncTick]);

  const openOnes = (list ?? []).filter((a) => a.status === "open");
  const closed = (list ?? []).filter((a) => a.status === "closed");

  return (
    <Screen title="Your actions" back="/home/">
      <header className="pt-2 pb-6">
        <div className="label-mono">Corrective actions</div>
        <h1 className="mt-2 text-[30px] leading-[1.08] font-semibold tracking-[-0.025em]">Assigned to you</h1>
        <p className="mt-1.5 text-[15px] text-ink-3">Overdue first, then by due date. Close one with a note and an after photo once it’s fixed.</p>
      </header>
      {list === null ? (
        <div className="space-y-3 border-y border-hair py-4">
          <div className="skeleton h-4 w-3/4" />
          <div className="skeleton h-4 w-1/2" />
        </div>
      ) : list.length === 0 ? (
        <Empty icon="check" title="Nothing assigned to you">
          When an inspection names you on a corrective action, it shows up here and on your home.
        </Empty>
      ) : (
        <div className="space-y-10">
          <section aria-labelledby="open-h" data-testid="my-open-actions">
            <h2 id="open-h" className="label-mono flex items-center gap-2 pb-1">
              Open <span className="tnum text-ink-4">{openOnes.length}</span>
            </h2>
            {openOnes.length === 0 ? (
              <p className="border-y border-hair py-4 text-[14.5px] text-ink-3">All closed.</p>
            ) : (
              <ul className="divide-y divide-hair border-y border-hair">
                {openOnes.map((a) => (
                  <ActionRow key={a.id} a={a} onOpen={setOpen} showOwner={false} />
                ))}
              </ul>
            )}
          </section>
          {closed.length > 0 && (
            <section aria-labelledby="closed-h" data-testid="my-closed-actions">
              <h2 id="closed-h" className="label-mono flex items-center gap-2 pb-1">
                Closed <span className="tnum text-ink-4">{closed.length}</span>
              </h2>
              <ul className="divide-y divide-hair border-y border-hair">
                {closed.slice(0, 30).map((a) => (
                  <ActionRow key={a.id} a={a} onOpen={setOpen} showOwner={false} />
                ))}
              </ul>
              {closed.length > 30 && <p className="pt-3 text-[13.5px] text-ink-3">The 30 most recently closed.</p>}
            </section>
          )}
        </div>
      )}
      <ActionSheet action={open} onClose={() => setOpen(null)} />
    </Screen>
  );
}
