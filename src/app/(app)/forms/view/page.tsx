"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { ContextBlock } from "@/components/form/context-block";
import { ActionRow, ActionSheet } from "@/components/actions";
import { RecordBody, usePdf } from "@/components/form/record";
import { SignatureImage } from "@/components/form/signature-pad";
import { SignSheet, SignatureSlots, SignerLine, namesOr } from "@/components/form/signatures";
import { Icon } from "@/components/icons";
import { Screen } from "@/components/shell";
import { Button, Empty, Pill, Spinner, cx, deviceWord, fmtDate, fmtDateTime } from "@/components/ui";
import { canReviseRecords } from "@/lib/access";
import { startRevision } from "@/lib/app/drafts";
import { useApp } from "@/lib/app/store";
import type { SignaturePayload } from "@/lib/data/adapter";
import type { CorrectiveAction, Signature, Submission, SubmissionVersion } from "@/lib/data/types";
import type { SignatureSlot } from "@/lib/forms/schema";
import { actionsTable, awaitingApprovalOnly, isApproval, slotApprovers, slotRequired, slotShown, slotsNeedingSignature } from "@/lib/forms/engine";
import { findTemplate } from "@/lib/forms/templates";
import { uuid } from "@/lib/sync/engine";

export default function ViewPage() {
  return (
    <Suspense fallback={null}>
      <View />
    </Suspense>
  );
}

function View() {
  const params = useSearchParams();
  const id = params.get("id");
  const filed = params.get("filed") === "1";
  const { adapter, syncTick } = useApp();
  const [s, setS] = useState<Submission | null | undefined>(undefined);
  const [versions, setVersions] = useState<SubmissionVersion[]>([]);

  useEffect(() => {
    if (!adapter || !id) return;
    adapter.getSubmission(id).then(setS).catch(() => setS(null));
    adapter.listVersions(id).then(setVersions).catch(() => setVersions([]));
  }, [adapter, id, syncTick]);

  if (s === undefined)
    return (
      <Screen title="Record" back={() => history.back()}>
        <div className="flex justify-center py-24 text-ink-4">
          <Spinner />
        </div>
      </Screen>
    );
  if (!s)
    return (
      <Screen title="Record" back="/home/">
        <Empty icon="locked" title="Record not available">
          It doesn’t exist or you don’t have access to it. Other people’s records need access to Records.
        </Empty>
      </Screen>
    );
  return <RecordView key={`${s.id}-${s.version}-${s.signatures.length}`} s={s} versions={versions} filed={filed} />;
}

function RecordView({ s, versions, filed }: { s: Submission; versions: SubmissionVersion[]; filed?: boolean }) {
  const { me, dir, engine, sync, toast, employeeName, topicTitle, adapter, syncTick } = useApp();
  const [actions, setActions] = useState<CorrectiveAction[] | null>(null);
  const [openAction, setOpenAction] = useState<CorrectiveAction | null>(null);
  const hasActions = !!actionsTable(findTemplate(s.templateId)!);
  useEffect(() => {
    if (!adapter || !hasActions) return;
    adapter.listActions({ submissionIds: [s.id] }).then(setActions).catch(() => setActions([]));
  }, [adapter, hasActions, s.id, syncTick]);
  const router = useRouter();
  const template = findTemplate(s.templateId)!;
  const { download } = usePdf();
  const [shown, setShown] = useState<SubmissionVersion | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [revising, setRevising] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [newSigs, setNewSigs] = useState<Signature[]>([]);
  const [approving, setApproving] = useState<SignatureSlot | null>(null);
  const lookups = useMemo(() => ({ employeeName, topicTitle }), [employeeName, topicTitle]);

  if (!me || !dir) return null;
  const project = dir.projects.find((p) => p.id === s.projectId);
  const needs = slotsNeedingSignature(template, [...s.signatures, ...newSigs], s.values);
  // The submitter's own slot waits for them, and approvals wait for the approver: both sign from their own sign-in.
  // Anyone else can collect the rest by passing the phone.
  const approversOf = (slot: (typeof needs)[number]) => slotApprovers(slot, project, s.submittedBy);
  const theirs = (slot: (typeof needs)[number]) => slot.who === "submitter" && s.submittedBy !== me.id;
  const notMineToApprove = (slot: (typeof needs)[number]) => isApproval(slot) && !approversOf(slot).includes(me.id);
  const collectable = needs.filter((n) => !theirs(n) && !notMineToApprove(n));
  const waiting = needs.filter(theirs);
  const approvalsWaiting = needs.filter(notMineToApprove);
  const myApprovals = collectable.filter(isApproval);
  const onlyApprovals = collectable.length > 0 && collectable.every(isApproval);
  const openCount = actions?.filter((a) => a.status === "open").length ?? 0;
  const pendingHere = sync.items.filter((i) => i.status !== "synced" && ((i.payload as { submissionId?: string }).submissionId === s.id || i.refId === s.id));
  const canRevise = canReviseRecords(me) || s.submittedBy === me.id;
  const viewing = shown && shown.version !== s.version ? shown : null;
  const values = viewing?.values ?? s.values;
  const signatures = viewing?.signatures ?? s.signatures;
  const highlight = viewing ? undefined : new Set((versions.find((v) => v.version === s.version && v.kind !== "signature")?.changes ?? []).map((c) => c.fieldId.split(".").slice(0, 2).join(".")).flatMap((x) => [x, x.split(".")[0]]));
  const supervisors = project ? ([project.superintendentId, project.pmId, ...project.personnelIds.filter((pid) => dir.employees.find((e) => e.id === pid)?.roles.includes("foreman"))].filter(Boolean) as string[]) : [];

  async function revise() {
    setRevising(true);
    const d = await startRevision(s, me!);
    router.push(`/forms/fill/?d=${d.id}`);
  }

  /** An approval is one sheet: sign as yourself and it's sent. */
  async function approve(sig: Signature) {
    if (!engine || !me) return;
    const payload: SignaturePayload = { submissionId: s.id, signatures: [sig], signedBy: me.id, signedByName: `${me.firstName} ${me.lastName}` };
    await engine.enqueue({ kind: "signature", refId: s.id, label: `${template.name} · approval`, projectId: s.projectId, payload, idempotencyKey: `sig-${uuid()}` });
    setApproving(null);
    toast(navigator.onLine ? "Approved" : `Approval saved on this ${deviceWord()}. It sends when you have signal.`, "ok");
  }

  const canApprove = !viewing && myApprovals.length > 0 && pendingHere.length === 0;
  const approveLabel = myApprovals.length === 1 ? myApprovals[0].label : "Approval";

  async function sendSignatures() {
    if (!engine || !me || !newSigs.length) return;
    const payload: SignaturePayload = { submissionId: s.id, signatures: newSigs, signedBy: me.id, signedByName: `${me.firstName} ${me.lastName}` };
    await engine.enqueue({ kind: "signature", refId: s.id, label: `${template.name} · signatures`, projectId: s.projectId, payload, idempotencyKey: `sig-${uuid()}` });
    setNewSigs([]);
    setCollecting(false);
    toast(navigator.onLine ? "Signatures sent" : `Signatures saved on this ${deviceWord()}. They send when you have signal.`, "ok");
  }

  return (
    <Screen
      title={template.name}
      back={() => (history.length > 1 ? router.back() : router.push("/records/"))}
      wide
    >
      <div className="max-w-[1120px] lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-16">
        <div className="min-w-0">
          <header className="pt-2 pb-6">
            <div className="label-mono flex flex-wrap items-center gap-x-2">
              <span className="text-accent-ink">{template.code}</span>
              <span>·</span>
              <span className="tnum">{fmtDate(s.formDate, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
            </div>
            <h1 className="mt-2 text-[30px] leading-[1.08] font-semibold tracking-[-0.025em]">{template.name}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {s.status === "complete" ? (
                <Pill tone="ok" icon="check">Complete</Pill>
              ) : awaitingApprovalOnly(template, s.signatures, s.values) ? (
                <Pill tone="warn" icon="sign">Awaiting approval</Pill>
              ) : (
                <Pill tone="warn" icon="pen">Needs signatures</Pill>
              )}
              {openCount > 0 && <Pill tone="bad">{openCount} open action{openCount === 1 ? "" : "s"}</Pill>}
              <Pill>Version {s.version}</Pill>
              {s.revisedAt && <span className="text-[13.5px] text-ink-3">Revised {fmtDateTime(s.revisedAt)} by {s.revisedByName}</span>}
            </div>
          </header>

          {/* Phones: the record's actions sit under its title, not at the bottom of a long page. */}
          {canApprove && (
            <div className="mb-2 lg:hidden">
              <Button variant="primary" size="lg" block icon="sign" onClick={() => setApproving(myApprovals[0])} data-testid="approve">
                Approve
              </Button>
            </div>
          )}
          <div className="mb-6 flex gap-2 lg:hidden">
            <Button
              variant={canApprove ? "secondary" : "primary"}
              size="lg"
              icon="download"
              className="flex-1"
              loading={pdfBusy}
              data-testid="download-pdf"
              onClick={async () => {
                setPdfBusy(true);
                await download(s, viewing ?? undefined).catch(() => toast("Couldn’t build the PDF", "bad"));
                setPdfBusy(false);
              }}
            >
              PDF{viewing ? ` (v${viewing.version})` : ""}
            </Button>
            {canRevise && !viewing && (
              <Button size="lg" icon="edit" className="flex-1" loading={revising} onClick={revise} disabled={pendingHere.length > 0} data-testid="revise">
                Revise
              </Button>
            )}
          </div>

          {filed && !viewing && (
            <div className="mb-6 flex items-start gap-3 rounded-[14px] bg-sky-wash px-4 py-3.5 text-[15px] leading-snug text-[#1d3c8f]" role="status" data-testid="already-filed">
              <Icon name="check" size={20} className="mt-0.5 shrink-0" />
              <span>
                Today’s {template.name} for {s.context.project.number} is already filed. There’s one per project per day.{canRevise ? " Revise it to add or correct anything." : ""}
              </span>
            </div>
          )}

          {viewing && (
            <div className="mb-6 flex items-center gap-3 rounded-[14px] bg-sky-wash px-4 py-3 text-[15px] text-[#1d3c8f]" role="status">
              <Icon name="history" size={20} />
              <span className="flex-1">
                Showing version {viewing.version} from {fmtDateTime(viewing.editedAt)}.
              </span>
              <button className="h-10 rounded-full px-3 font-semibold hover:bg-white/60" onClick={() => setShown(null)}>
                Back to current
              </button>
            </div>
          )}

          {pendingHere.length > 0 && (
            <div className="mb-6 flex items-center gap-3 rounded-[14px] bg-warn-wash px-4 py-3 text-[15px] text-[#5f3b03]" role="status">
              <Icon name="device" size={20} />
              A change to this record is saved on this {deviceWord()} and waiting to sync.
            </div>
          )}

          <ContextBlock ctx={s.context} wantGps={!!s.context.gps} wantWeather={!!s.context.weather} submittedAt={s.submittedAt} />

          <div className="mt-8">
            <RecordBody
              template={template}
              values={values}
              attachments={viewing?.attachments ?? s.attachments}
              lookups={lookups}
              highlight={highlight}
              // The current version lists its corrective actions as they stand now, each one tappable.
              renderField={(f) =>
                !viewing && hasActions && f.type === "table" && f.actionsForFailed ? (
                  <div className="py-3" data-testid="record-actions">
                    <dt className="pb-1 text-[14px] font-medium text-ink-3">
                      {f.label}
                      {actions && actions.length > 0 && <span className="tnum ml-2 text-ink-4">{openCount ? `${openCount} open` : "all closed"}</span>}
                    </dt>
                    <dd>
                      {actions === null ? (
                        <div className="skeleton my-2 h-4 w-2/3" />
                      ) : actions.length === 0 ? (
                        <span className="text-[15px] text-ink-3">None</span>
                      ) : (
                        <ul className="divide-y divide-hair">
                          {actions.map((a) => (
                            <ActionRow key={a.id} a={a} onOpen={setOpenAction} />
                          ))}
                        </ul>
                      )}
                    </dd>
                  </div>
                ) : undefined
              }
            />
          </div>

          <section className="mt-10" aria-labelledby="sigs">
            <h2 id="sigs" className="label-mono pb-2">
              Signatures
            </h2>
            <ul className="divide-y divide-hair border-y border-hair">
              {template.signatures.filter((slot) => slotShown(template, slot, values, signatures)).map((slot) => {
                const list = signatures.filter((x) => x.slot === slot.id);
                const required = slotRequired(template, slot, values);
                return (
                  <li key={slot.id} className="py-3.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[15px] font-semibold">{slot.label}</span>
                      {!list.some((x) => x.valid) && (
                        <span className={cx("text-right text-[13.5px]", required ? "font-semibold text-bad" : "text-ink-4")}>
                          {isApproval(slot) && required
                            ? approversOf(slot).length
                              ? `Waiting on ${namesOr(approversOf(slot), employeeName)}`
                              : "No approver on this project"
                            : required
                              ? "Required, not signed"
                              : "Not signed"}
                        </span>
                      )}
                    </div>
                    {list.length > 0 && (
                      <ul className="mt-2 space-y-2">
                        {list.map((sig) => (
                          <li key={sig.id} className="flex items-center gap-3 sm:gap-4">
                            <div className="w-[112px] shrink-0 overflow-hidden sm:w-[140px]">
                              <SignatureImage sig={sig} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <SignerLine sig={sig} />
                              {!sig.valid && (
                                <div className="mt-0.5 text-[13px] font-semibold text-warn">
                                  Voided {sig.invalidatedAt ? fmtDateTime(sig.invalidatedAt) : ""}: {sig.invalidatedReason?.toLowerCase()}
                                </div>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {!viewing && (needs.length > 0 || collecting) && (
            <section className="mt-10" aria-labelledby="collect">
              {!collecting ? (
                <div className="rounded-[16px] bg-accent-wash px-5 py-4" data-testid={myApprovals.length ? "your-approval" : undefined}>
                  <div id="collect" className="text-[16px] font-semibold text-accent-ink">
                    {onlyApprovals
                      ? "Your approval is needed"
                      : collectable.length === 0 && waiting.length === 0 && approvalsWaiting.length > 0
                        ? "Awaiting approval"
                        : `${needs.length} signature${needs.length === 1 ? "" : "s"} needed`}
                  </div>
                  {onlyApprovals ? (
                    <p className="mt-1 text-[15px] text-ink-2">
                      {myApprovals.map((n) => n.label).join(", ")}. Read the record, then sign as yourself. {s.submittedByName} filed it and can’t approve it.
                    </p>
                  ) : (
                    collectable.length > 0 && (
                      <p className="mt-1 text-[15px] text-ink-2">
                        {collectable.map((n) => n.label).join(", ")}.{collectable.some((n) => !isApproval(n)) ? " Hand the phone to each signer." : ""}
                      </p>
                    )
                  )}
                  {approvalsWaiting.map((n) => (
                    <p key={n.id} className="mt-1 text-[15px] text-ink-2" data-testid="waiting-on-approver">
                      {n.label}: {approversOf(n).length ? <>waiting on <b>{namesOr(approversOf(n), employeeName)}</b>, who approve{approversOf(n).length === 1 ? "s" : ""} from their own sign-in.</> : "no approver is set on this project. An administrator can set the superintendent and PM."}
                    </p>
                  ))}
                  {waiting.length > 0 && (
                    <p className="mt-1 text-[15px] text-ink-2" data-testid="waiting-on-submitter">
                      {waiting.map((n) => n.label).join(", ")}: waiting on <b>{s.submittedByName}</b>, who signs from their own sign-in.
                    </p>
                  )}
                  {collectable.length > 0 &&
                    (onlyApprovals ? (
                      <Button variant="primary" size="lg" icon="sign" className="mt-3" onClick={() => setApproving(myApprovals[0])} disabled={!canApprove} data-testid="approve-bottom">
                        Approve
                      </Button>
                    ) : (
                      <Button variant="primary" size="lg" icon="pen" className="mt-3" onClick={() => setCollecting(true)} data-testid="collect-signatures">
                        Collect signatures
                      </Button>
                    ))}
                </div>
              ) : (
                <>
                  <h2 id="collect" className="mb-4 text-[21px] font-semibold tracking-[-0.02em]">
                    Collect signatures
                  </h2>
                  <SignatureSlots
                    template={template}
                    values={s.values}
                    signatures={[...s.signatures, ...newSigs]}
                    me={me}
                    submitter={{ id: s.submittedBy, name: s.submittedByName }}
                    employees={dir.employees}
                    supervisors={supervisors}
                    project={project}
                    only={slotsNeedingSignature(template, s.signatures, s.values).filter((x) => !notMineToApprove(x)).map((x) => x.id)}
                    onAdd={(sig) => setNewSigs((l) => [...l, sig])}
                    onRemove={(sid) => setNewSigs((l) => l.filter((x) => x.id !== sid))}
                    removable={(sig) => newSigs.some((x) => x.id === sig.id)}
                  />
                  <div className="mt-6 flex gap-2">
                    <Button size="lg" onClick={() => (setCollecting(false), setNewSigs([]))}>
                      Cancel
                    </Button>
                    <Button variant="primary" size="lg" disabled={!newSigs.length} onClick={sendSignatures} data-testid="send-signatures">
                      Save {newSigs.length || ""} signature{newSigs.length === 1 ? "" : "s"}
                    </Button>
                  </div>
                </>
              )}
            </section>
          )}
        </div>

        <aside className="mt-10 lg:mt-0 lg:pt-2">
          <div className="space-y-2 lg:sticky lg:top-6">
            <div className="hidden space-y-2 lg:block">
              {canApprove && (
                <div className="pb-3">
                  <Button variant="primary" size="lg" block icon="sign" onClick={() => setApproving(myApprovals[0])} data-testid="approve">
                    Approve
                  </Button>
                  <p className="mt-2 text-[13.5px] leading-snug text-ink-3">
                    {approveLabel}. Filed by {s.submittedByName}; you sign as yourself.
                  </p>
                </div>
              )}
              <Button
                variant={canApprove ? "secondary" : "primary"}
                size="lg"
                block
                icon="download"
                loading={pdfBusy}
                data-testid="download-pdf"
                onClick={async () => {
                  setPdfBusy(true);
                  await download(s, viewing ?? undefined).catch(() => toast("Couldn’t build the PDF", "bad"));
                  setPdfBusy(false);
                }}
              >
                Download PDF{viewing ? ` (v${viewing.version})` : ""}
              </Button>
              {canRevise && !viewing && (
                <Button size="lg" block icon="edit" loading={revising} onClick={revise} disabled={pendingHere.length > 0} data-testid="revise">
                  Revise
                </Button>
              )}
            </div>

            <section className="lg:pt-8" aria-labelledby="history">
              <h2 id="history" className="label-mono pb-2">
                History
              </h2>
              <ol className="relative border-l border-hair pl-5">
                {(versions.length ? [...versions].reverse() : []).map((v) =>
                  v.kind === "signature" ? (
                    // A signature added to a version: an approval or a re-signing. The content didn't change.
                    <li key={v.id} className="relative pb-6 last:pb-0" data-testid="history-signature">
                      <span className="absolute top-1.5 -left-[24px] h-2 w-2 rounded-full bg-paper ring-[1.5px] ring-ink-4" />
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[14.5px] font-semibold">{signatureEventTitle(v.reason)}</span>
                        <span className="tnum text-[12.5px] text-ink-3">{fmtDateTime(v.editedAt)}</span>
                      </div>
                      <div className="text-[14px] text-ink-2">
                        {v.editedByName}
                        {signatureEventDetail(v.reason)}
                      </div>
                    </li>
                  ) : (
                  <li key={v.id} className="relative pb-6 last:pb-0">
                    <span className={cx("absolute top-1.5 -left-[25px] h-2.5 w-2.5 rounded-full ring-4 ring-paper", v.version === s.version ? "bg-accent" : "bg-hair-2")} />
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[14.5px] font-semibold">Version {v.version}</span>
                      <span className="tnum text-[12.5px] text-ink-3">{fmtDateTime(v.editedAt)}</span>
                    </div>
                    <div className="text-[14px] text-ink-2">{v.version === 1 ? `Submitted by ${v.editedByName}` : `${v.editedByName}: ${v.reason}`}</div>
                    {v.changes.length > 0 && (
                      <details className="mt-1.5 group">
                        <summary className="flex h-11 cursor-pointer list-none items-center gap-1 text-[13.5px] font-semibold text-ink-3 hover:text-ink">
                          <Icon name="chev-r" size={15} className="transition-transform group-open:rotate-90" />
                          {v.changes.length} change{v.changes.length === 1 ? "" : "s"}
                        </summary>
                        <ul className="mt-1 space-y-2">
                          {v.changes.map((c) => (
                            <li key={c.fieldId} className="text-[13.5px] leading-snug">
                              <div className="font-medium">{c.label}</div>
                              <div className="text-bad line-through decoration-bad/40">{c.before}</div>
                              <div className="text-ok">{c.after}</div>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {v.invalidatedSignatureIds.length > 0 && <div className="mt-1 text-[13px] font-semibold text-warn">Voided {v.invalidatedSignatureIds.length} signature{v.invalidatedSignatureIds.length === 1 ? "" : "s"}</div>}
                    {v.version !== s.version && (
                      <button className="mt-1 h-11 text-[13.5px] font-semibold text-ink-3 underline decoration-hair-2 underline-offset-4 hover:text-ink" onClick={() => setShown(v)}>
                        View this version
                      </button>
                    )}
                  </li>
                  ),
                )}
                {versions.length === 0 && <li className="text-[14px] text-ink-3">Submitted {fmtDateTime(s.submittedAt)} by {s.submittedByName}. No revisions.</li>}
              </ol>
            </section>
          </div>
        </aside>
      </div>
      <ActionSheet action={openAction} onClose={() => setOpenAction(null)} />
      {approving && (
        <SignSheet
          key={approving.id}
          slot={approving}
          onClose={() => setApproving(null)}
          me={me}
          employees={dir.employees}
          crew={[]}
          supervisors={[]}
          roster={[]}
          named={null}
          signed={[]}
          confirmLabel="Approve and sign"
          onSign={approve}
        />
      )}
    </Screen>
  );
}

/** "Approved (Supervisor approval)" -> "Approved"; "Re-signed after version 2" -> "Re-signed". */
function signatureEventTitle(reason: string) {
  if (reason.startsWith("Approved")) return "Approved";
  if (reason.startsWith("Re-signed")) return "Re-signed";
  return "Signed";
}

function signatureEventDetail(reason: string) {
  const m = reason.match(/^Approved \((.+)\)$/);
  if (m) return ` · ${m[1]}`;
  const r = reason.match(/^Re-signed (after version \d+)$/);
  if (r) return ` · ${r[1]}`;
  const g = reason.match(/^Signed: (.+)$/);
  return g ? ` · ${g[1]}` : "";
}
