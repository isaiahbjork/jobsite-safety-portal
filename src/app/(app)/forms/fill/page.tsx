"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ContextBlock } from "@/components/form/context-block";
import { FieldInput, type FieldEnv } from "@/components/form/fields";
import { SignatureSlots } from "@/components/form/signatures";
import { Icon } from "@/components/icons";
import { Screen } from "@/components/shell";
import { Button, Empty, Sheet, Spinner, cx, deviceWord, fmtTime } from "@/components/ui";
import { filedOn, submitDraft } from "@/lib/app/drafts";
import { useApp } from "@/lib/app/store";
import { getPosition, getWeather } from "@/lib/conditions";
import type { Draft, FormValues, ProjectActivity, Submission } from "@/lib/data/types";
import { blobs, draftOwner, drafts } from "@/lib/device/db";
import {
  diffValues,
  dropRemovedCrew,
  invalidateSignatures,
  isVisible,
  progress,
  pruneHidden,
  sectionProgress,
  slotsVoidedBy,
  syncActionRows,
  validate,
  voidRemovedCrew,
} from "@/lib/forms/engine";
import { findTemplate } from "@/lib/forms/templates";
import type { Field } from "@/lib/forms/schema";
import { addAttachment } from "@/lib/media";

export default function FillPage() {
  return (
    <Suspense fallback={null}>
      <Fill />
    </Suspense>
  );
}

function Fill() {
  const id = useSearchParams().get("d");
  const { me } = useApp();
  const [draft, setDraft] = useState<Draft | null | undefined>(undefined);
  useEffect(() => {
    if (!id) return setDraft(null);
    if (!me) return;
    // Drafts are private to the person who started them, even on a shared phone.
    drafts.get(id).then((d) => setDraft(d && d.state === "editing" && draftOwner(d) === me.id ? d : null));
  }, [id, me]);

  if (draft === undefined)
    return (
      <Screen title="Form">
        <div className="flex justify-center py-24 text-ink-4">
          <Spinner />
        </div>
      </Screen>
    );
  if (!draft)
    return (
      <Screen title="Form" back="/forms/">
        <Empty icon="forms" title={`This draft isn’t on this ${deviceWord()}`}>
          It may have been submitted already or discarded. Submitted forms are under My forms.
        </Empty>
      </Screen>
    );
  return <Editor initial={draft} />;
}

function Editor({ initial }: { initial: Draft }) {
  const { me, dir, engine, adapter, toast, employeeName, topicTitle } = useApp();
  const router = useRouter();
  const template = findTemplate(initial.templateId)!;
  const [draft, setDraft] = useState(initial);
  const [showErrors, setShowErrors] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(initial.updatedAt);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [errorStep, setErrorStep] = useState(0);
  const [original, setOriginal] = useState<Submission | null>(null);
  const [alreadyFiled, setAlreadyFiled] = useState<Submission | null>(null);
  const [talks, setTalks] = useState<ProjectActivity[] | null>(null);
  const dirty = useRef(false);

  const project = dir?.projects.find((p) => p.id === draft.projectId) ?? null;
  const isRevision = !!draft.revisionOf;

  // System context: GPS and weather are captured once, when the form starts. Never on a revision.
  useEffect(() => {
    if (isRevision || !project) return;
    const ctx = initial.context;
    if (template.context.gps && !ctx.gps) getPosition(project).then((gps) => setDraft((d) => ({ ...d, context: { ...d.context, gps } })));
    if (template.context.weather && !ctx.weather) getWeather(project).then((weather) => setDraft((d) => ({ ...d, context: { ...d.context, weather } })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (draft.revisionOf && adapter) adapter.getSubmission(draft.revisionOf.submissionId).then(setOriginal);
  }, [draft.revisionOf, adapter]);

  // A Daily Report's "Toolbox talk held today?" checks against the talks actually filed on the job.
  const asksToolbox = template.sections.some((sec) => sec.fields.some((f) => f.id === "toolbox_held"));
  useEffect(() => {
    if (!asksToolbox || !adapter) return;
    const since = new Date(Date.now() - 21 * 86400_000);
    const pad2 = (n: number) => String(n).padStart(2, "0");
    adapter
      .projectActivity(`${since.getFullYear()}-${pad2(since.getMonth() + 1)}-${pad2(since.getDate())}`)
      .then((a) => setTalks(a.filter((x) => x.templateId === "toolbox-talk" && x.projectId === initial.projectId)))
      .catch(() => setTalks(null));
  }, [asksToolbox, adapter, initial.projectId]);
  const reportDay = typeof draft.values.report_date === "string" ? (draft.values.report_date as string) : draft.startedAt.slice(0, 10);
  const talkOnFile = talks?.find((t) => t.formDate === reportDay);
  // Answer it from the record when the talk is on file and nobody has answered yet.
  useEffect(() => {
    if (asksToolbox && talkOnFile && draftRef.current.values.toolbox_held === undefined && !draftRef.current.revisionOf) setValueRef.current("toolbox_held", true);
  }, [asksToolbox, talkOnFile]);

  // Autosave to the phone, debounced. Survives a closed tab, a dead battery restart, no signal.
  useEffect(() => {
    if (draft === initial) return;
    dirty.current = true;
    setSaving(true);
    const t = setTimeout(async () => {
      const updatedAt = new Date().toISOString();
      await drafts.put({ ...draft, updatedAt, untouched: pristine(draft) || undefined });
      dirty.current = false;
      setSaving(false);
      setSavedAt(updatedAt);
    }, 450);
    return () => clearTimeout(t);
  }, [draft, initial]);

  // Flush on hide, so switching apps mid-form never loses a keystroke.
  useEffect(() => {
    const flush = () => {
      if (dirty.current) void drafts.put({ ...draftRef.current, updatedAt: new Date().toISOString() });
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, []);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // Nothing entered yet: only the system's own context (GPS, weather) or the toolbox answer it fills from the record.
  const pristine = useCallback(
    (d: Draft) => {
      if (!initial.untouched || d.signatures.length || d.attachments.length) return false;
      const strip = (v: FormValues) => JSON.stringify({ ...v, toolbox_held: undefined });
      return strip(d.values) === strip(initial.values);
    },
    [initial],
  );

  // Every change keeps the derived parts in step: a corrective action per item at risk, and (on a new form)
  // no crew signatures from people who were unticked after signing.
  const setValue = useCallback(
    (fieldId: string, v: unknown) =>
      setDraft((d) => {
        const values = syncActionRows(template, { ...d.values, [fieldId]: v });
        const signatures = d.revisionOf ? d.signatures : dropRemovedCrew(template, values, d.signatures);
        return { ...d, values, signatures };
      }),
    [template],
  );

  const setValueRef = useRef(setValue);
  setValueRef.current = setValue;

  const env: FieldEnv = useMemo(
    () => ({
      template,
      values: draft.values,
      attachments: draft.attachments,
      employees: dir?.employees ?? [],
      assigned: project?.personnelIds ?? [],
      topics: dir?.topics ?? [],
      addFiles: async (field: Field, files: File[], kind) => {
        for (const f of files) {
          try {
            const a = await addAttachment(f, field.id, kind);
            setDraft((d) => ({ ...d, attachments: [...d.attachments, a], values: { ...d.values, [field.id]: [...((d.values[field.id] as string[]) ?? []), a.id] } }));
          } catch (e) {
            toast((e as Error).message, "bad");
          }
        }
      },
      capture: async (fieldKey: string, files: File[]) => {
        const ids: string[] = [];
        for (const f of files) {
          try {
            const a = await addAttachment(f, fieldKey, "photo");
            ids.push(a.id);
            setDraft((d) => ({ ...d, attachments: [...d.attachments, a] }));
          } catch (e) {
            toast((e as Error).message, "bad");
          }
        }
        return ids;
      },
      removeAttachment: (aid) => {
        void blobs.delete(aid);
        setDraft((d) => {
          const a = d.attachments.find((x) => x.id === aid);
          // Checklist item photos ("field.item") are unlinked by the checklist itself.
          const field = a?.fieldId && !a.fieldId.includes(".") ? a.fieldId : undefined;
          return {
            ...d,
            attachments: d.attachments.filter((x) => x.id !== aid),
            values: field ? { ...d.values, [field]: ((d.values[field] as string[]) ?? []).filter((x) => x !== aid) } : d.values,
          };
        });
      },
    }),
    [template, draft.values, draft.attachments, dir, project, toast],
  );


  const lookups = useMemo(() => ({ employeeName, topicTitle }), [employeeName, topicTitle]);

  // Revisions: what changed against the record, and which signatures that will void.
  const changes = useMemo(
    () => (original ? diffValues(template, original.values, pruneHidden(template, draft.values), lookups) : []),
    [original, template, draft.values, lookups],
  );
  const voidSlots = useMemo(() => (original ? slotsVoidedBy(template, changes) : []), [original, template, changes]);
  const willVoid = useMemo(
    () => (original ? invalidateSignatures(template, changes, original.signatures, me?.id ?? "", "").voided : []),
    [original, template, changes, me],
  );

  // On a revision, show signatures as they will be after the change: voided ones need collecting again.
  const shownSignatures = useMemo(() => {
    if (!original) return draft.signatures;
    const at = new Date().toISOString();
    const afterChanges = invalidateSignatures(template, changes, draft.signatures, me?.id ?? "", at).signatures;
    return voidRemovedCrew(template, draft.values, afterChanges, me?.id ?? "", at).signatures;
  }, [original, template, changes, draft.signatures, draft.values, me]);
  const check = useMemo(() => {
    const r = validate(template, draft.values, shownSignatures, { submitterId: draft.context.employee.id });
    // A revision can be saved before everyone re-signs; the record then shows as needing signatures.
    return isRevision ? { ...r, signatureErrors: {}, valid: Object.keys(r.fieldErrors).length === 0 } : r;
  }, [template, draft.values, shownSignatures, isRevision]);
  const prog = progress(template, draft.values, shownSignatures);
  const sections = sectionProgress(template, draft.values);

  const errorIds = useMemo(() => {
    const order = [...template.sections.flatMap((sec) => sec.fields.map((f) => f.id)), ...template.signatures.map((sl) => `sig-${sl.id}`)];
    const bad = new Set([...Object.keys(check.fieldErrors), ...Object.keys(check.signatureErrors).map((k) => `sig-${k}`)]);
    return order.filter((id) => bad.has(id));
  }, [template, check]);

  if (!me || !dir) return null;
  const supervisors = project ? [project.superintendentId, project.pmId, ...project.personnelIds.filter((pid) => dir.employees.find((e) => e.id === pid)?.roles.includes("foreman"))].filter(Boolean) as string[] : [];

  function jumpTo(id: string) {
    const el = document.getElementById(id);
    if (!el) return;
    // Land on the control that's missing its answer (so the keyboard opens): the first empty required one,
    // then any empty one, then the first control. Never a stepper button or a cell that's already filled.
    const controls = [...el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input:not([type=hidden]):not([type=file]), textarea, select")];
    const empty = (c: { value: string }) => !c.value.trim();
    const target = controls.find((c) => empty(c) && (c.required || c.getAttribute("aria-required") === "true")) ?? controls.find(empty) ?? controls[0] ?? el.querySelector<HTMLElement>("button, [tabindex]");
    (target ?? el).scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => target?.focus({ preventScroll: true }), 350);
  }

  async function onSubmit() {
    if (!check.valid) {
      // Each tap steps to the next thing to fix, in form order.
      const next = errorIds[showErrors ? (errorStep + 1) % errorIds.length : 0];
      setErrorStep(showErrors ? (errorStep + 1) % errorIds.length : 0);
      setShowErrors(true);
      if (next) jumpTo(next);
      return;
    }
    setShowErrors(true);
    if (isRevision) return setReviewOpen(true);
    if (template.onePerProjectDay) {
      const date = template.dateField && typeof draft.values[template.dateField] === "string" ? (draft.values[template.dateField] as string) : draft.startedAt.slice(0, 10);
      const filed = await filedOn(adapter, template.id, draft.projectId, date);
      if (filed) return setAlreadyFiled(filed);
    }
    await send();
  }

  async function send() {
    if (!engine) return;
    setSubmitting(true);
    const d = { ...draftRef.current, updatedAt: new Date().toISOString() };
    // "Toolbox talk held? Yes" is checked against the talks on file, and the answer goes on the record.
    if (asksToolbox && talks !== null) {
      const { toolbox_on_file: _, ...rest } = d.values;
      d.values = d.values.toolbox_held === true ? { ...rest, toolbox_on_file: !!talkOnFile } : rest;
    }
    await drafts.put(d);
    await submitDraft(d, engine, reason);
    toast(
      isRevision
        ? navigator.onLine
          ? "Revision saved. Sending…"
          : `Revision saved on this ${deviceWord()}. It sends when you have signal.`
        : navigator.onLine
          ? "Submitted. Sending to the office…"
          : `Saved on this ${deviceWord()}. It sends when you have signal.`,
      "ok",
    );
    router.replace(isRevision ? `/forms/view/?id=${d.revisionOf!.submissionId}` : "/forms/?tab=mine");
  }

  async function discard() {
    for (const a of draft.attachments) await blobs.delete(a.id);
    await drafts.delete(draft.id);
    router.replace("/forms/");
  }

  let sectionNo = 0;
  return (
    <Screen
      wide
      title={isRevision ? `Revise ${template.name}` : template.name}
      back={async () => {
        // Opened and backed out of: no draft left behind.
        if (!isRevision && pristine(draftRef.current)) await drafts.delete(draftRef.current.id);
        router.back();
      }}
      actions={
        <button
          onClick={() => setConfirmDiscard(true)}
          aria-label={isRevision ? "Cancel revision" : "Discard draft"}
          className="press inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-ink-3 hover:bg-ink/[0.05] hover:text-bad"
        >
          <Icon name="trash" size={19} /> <span className="hidden lg:inline">{isRevision ? "Cancel revision" : "Discard"}</span>
        </button>
      }
    >
      <div className="max-w-[1080px] lg:grid lg:grid-cols-[minmax(0,1fr)_220px] lg:gap-16">
        <div className="min-w-0">
          <header className="pt-2 pb-6">
            <div className="label-mono flex items-center gap-2">
              <span className="text-accent-ink">{template.code}</span> · {template.minutes} min
            </div>
            <h1 className="mt-2 text-[30px] leading-[1.08] font-semibold tracking-[-0.025em]">{isRevision ? `Revise ${template.name}` : template.name}</h1>
            <p className="mt-2 max-w-[56ch] text-[15.5px] leading-relaxed text-ink-3">{template.description}</p>
            <SaveState saving={saving} savedAt={savedAt} />
          </header>

          {isRevision && original && (
            <div className="mb-6 rounded-[14px] bg-sky-wash px-4 py-3.5 text-[15px] leading-snug text-[#1d3c8f]" role="status">
              <div className="font-semibold">Editing version {original.version}</div>
              <div className="mt-0.5">
                {changes.length === 0
                  ? "No changes yet. Every change is kept in the record’s history with your name."
                  : `${changes.length} change${changes.length === 1 ? "" : "s"}.${willVoid.length ? ` ${willVoid.length} signature${willVoid.length === 1 ? "" : "s"} (${voidSlots.map((s) => s.label).join(", ")}) will need signing again.` : " No signatures are affected."}`}
              </div>
            </div>
          )}

          <ContextBlock ctx={draft.context} wantGps={template.context.gps} wantWeather={template.context.weather} collapsible />

          {template.sections.map((section) => {
            const fields = section.fields.filter((f) => isVisible(f, draft.values));
            if (!fields.length) return null;
            sectionNo++;
            return (
              <section key={section.id} id={`sec-${section.id}`} className="scroll-mt-20 pt-10" aria-labelledby={`h-${section.id}`}>
                <div className="mb-5 flex items-baseline gap-3">
                  <span className="tnum font-mono text-[13px] text-ink-4">{String(sectionNo).padStart(2, "0")}</span>
                  <div>
                    <h2 id={`h-${section.id}`} className="text-[21px] font-semibold tracking-[-0.02em]">
                      {section.title}
                    </h2>
                    {section.description && <p className="mt-1 text-[15px] leading-snug text-ink-3">{section.description}</p>}
                  </div>
                </div>
                <div className="grid gap-x-5 gap-y-6 sm:grid-cols-2">
                  {fields.map((f) => (
                    <div key={f.id} className={cx("min-w-0 scroll-mt-24", !f.half && "sm:col-span-2")}>
                      <FieldInput field={f} value={draft.values[f.id]} onChange={(v) => setValue(f.id, v)} error={showErrors ? check.fieldErrors[f.id] : null} env={env} sectionTitle={section.title} />
                      {f.id === "toolbox_held" && (talkOnFile || draft.values.toolbox_held === true) && (
                        <ToolboxNote talk={talkOnFile} projectNumber={draft.context.project.number} canStart={!!me && !!findTemplate("toolbox-talk")?.roles?.some((r) => me.roles.includes(r))} />
                      )}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}

          <section id="sec-signatures" className="scroll-mt-20 pt-12" aria-labelledby="h-signatures">
            <div className="mb-5 flex items-baseline gap-3">
              <span className="tnum font-mono text-[13px] text-ink-4">{String(sectionNo + 1).padStart(2, "0")}</span>
              <h2 id="h-signatures" className="text-[21px] font-semibold tracking-[-0.02em]">
                Signatures
              </h2>
            </div>
            <SignatureSlots
              template={template}
              values={draft.values}
              signatures={shownSignatures}
              me={me}
              submitter={{ id: draft.context.employee.id, name: draft.context.employee.name }}
              employees={dir.employees}
              supervisors={supervisors}
              project={project}
              filing={!isRevision}
              errors={showErrors ? check.signatureErrors : undefined}
              onAdd={(s) => setDraft((d) => ({ ...d, signatures: [...d.signatures, s] }))}
              onRemove={(sid) => setDraft((d) => ({ ...d, signatures: d.signatures.filter((x) => x.id !== sid) }))}
              removable={(sig) => !original?.signatures.some((o) => o.id === sig.id)}
            />
          </section>

          <div className="sticky bottom-0 z-10 -mx-5 mt-12 bg-paper px-5 pt-3 pb-[max(12px,var(--safe-bottom))] shadow-[0_-1px_0_var(--color-hair)] lg:mx-0 lg:px-0 lg:pb-6 lg:shadow-none">
            <div className="mb-2.5 h-1 overflow-hidden rounded-full bg-hair" aria-hidden="true">
              <div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-[var(--ease-out)]" style={{ width: `${Math.round(prog.ratio * 100)}%` }} />
            </div>
            {showErrors && !check.valid ? (
              <Button variant="primary" size="lg" block onClick={onSubmit} data-testid="submit-form" iconRight="arrow" className="bg-bad hover:bg-[#a02f24]">
                {errorIds.length} to fix · Next
              </Button>
            ) : (
              <Button variant="primary" size="lg" block onClick={onSubmit} loading={submitting} data-testid="submit-form" iconRight="arrow">
                {isRevision ? "Save revision" : check.valid ? "Submit" : `Submit · ${prog.total - prog.done} left`}
              </Button>
            )}
          </div>
        </div>

        <aside className="hidden lg:block">
          <nav className="sticky top-8 pt-[120px]" aria-label="Form sections">
            <div className="label-mono mb-3">{Math.round(prog.ratio * 100)}% complete</div>
            <ol className="space-y-0.5">
              {sections.map((s) =>
                template.sections.find((x) => x.id === s.id)!.fields.some((f) => isVisible(f, draft.values)) ? (
                  <li key={s.id}>
                    <button onClick={() => jumpTo(`sec-${s.id}`)} className="flex h-10 w-full items-center gap-2.5 rounded-[10px] px-2 text-left text-[14.5px] hover:bg-ink/[0.04]">
                      <StepDot done={s.complete && (s.touched || s.total > 0)} error={showErrors && !s.complete} />
                      <span className={cx("truncate", s.complete ? "text-ink" : "text-ink-2")}>{s.title}</span>
                    </button>
                  </li>
                ) : null,
              )}
              <li>
                <button onClick={() => jumpTo("sec-signatures")} className="flex h-10 w-full items-center gap-2.5 rounded-[10px] px-2 text-left text-[14.5px] hover:bg-ink/[0.04]">
                  <StepDot done={Object.keys(check.signatureErrors).length === 0} error={showErrors && Object.keys(check.signatureErrors).length > 0} />
                  Signatures
                </button>
              </li>
            </ol>
          </nav>
        </aside>
      </div>

      <Sheet
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title={isRevision ? "Cancel this revision?" : "Discard this draft?"}
        footer={
          <div className="flex gap-2">
            <Button block size="lg" onClick={() => setConfirmDiscard(false)}>
              Keep editing
            </Button>
            <Button block size="lg" variant="danger" onClick={discard}>
              {isRevision ? "Cancel revision" : "Discard"}
            </Button>
          </div>
        }
      >
        <p className="text-[15.5px] leading-relaxed text-ink-2">
          {isRevision ? `The record stays as it is. Your edits on this ${deviceWord()} are removed.` : `Everything entered on this ${deviceWord()}, including photos and signatures, is removed. This can’t be undone.`}
        </p>
      </Sheet>

      <Sheet
        open={!!alreadyFiled}
        onClose={() => setAlreadyFiled(null)}
        title={`${template.name} already filed`}
        footer={
          <div className="flex gap-2">
            <Button block size="lg" onClick={() => (setAlreadyFiled(null), jumpTo(template.dateField ?? "sec-signatures"))}>
              Change the date
            </Button>
            <Button block size="lg" variant="primary" onClick={() => alreadyFiled && router.push(`/forms/view/?id=${alreadyFiled.id}&filed=1`)} data-testid="open-filed">
              Open it
            </Button>
          </div>
        }
      >
        {alreadyFiled && (
          <p className="text-[15.5px] leading-relaxed text-ink-2">
            {alreadyFiled.submittedByName} filed the {template.name} for {alreadyFiled.context.project.number} on {new Date(`${alreadyFiled.formDate}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}. There’s one per project per day, so crew hours aren’t counted twice. Open it and revise it to add what’s missing. Your draft stays on this {deviceWord()}.
          </p>
        )}
      </Sheet>

      <Sheet
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Save revision"
        wide
        footer={
          <Button variant="primary" size="lg" block disabled={!reason.trim() || changes.length === 0} loading={submitting} onClick={send} data-testid="confirm-revision">
            {changes.length === 0 ? "Nothing changed" : `Save version ${(original?.version ?? 1) + 1}`}
          </Button>
        }
      >
        <label className="block">
          <span className="mb-2 block text-[15px] font-medium">Reason for the change *</span>
          <input className="field" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Corrected crew count after payroll check" data-autofocus />
        </label>
        <div className="label-mono mt-6 mb-2">
          {changes.length} change{changes.length === 1 ? "" : "s"}
        </div>
        <ul className="divide-y divide-hair border-y border-hair">
          {changes.map((c) => (
            <li key={c.fieldId} className="py-3 text-[14.5px]">
              <div className="font-semibold">{c.label}</div>
              <div className="mt-1 grid gap-1 sm:grid-cols-2">
                <del className="rounded-[8px] bg-bad-wash px-2 py-1 text-[#7a2117] decoration-[#7a2117]/40">{c.before}</del>
                <ins className="rounded-[8px] bg-ok-wash px-2 py-1 text-[#0f4d31] no-underline">{c.after}</ins>
              </div>
            </li>
          ))}
        </ul>
        {willVoid.length > 0 && (
          <p className="mt-4 flex gap-2 rounded-[12px] bg-warn-wash px-3.5 py-3 text-[14.5px] leading-snug text-[#5f3b03]">
            <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
            These signatures will be voided and the record marked as needing signatures: {willVoid.map((s) => s.signerName).join(", ")}.
          </p>
        )}
      </Sheet>
    </Screen>
  );
}

/** Under "Toolbox talk held today?": the talk on file for that day, or a nudge to file the one that was held. */
function ToolboxNote({ talk, projectNumber, canStart }: { talk?: ProjectActivity; projectNumber: string; canStart: boolean }) {
  const { topicTitle } = useApp();
  if (talk)
    return (
      <p className="mt-2 flex items-start gap-2 text-[14px] leading-snug text-ok" data-testid="toolbox-on-file">
        <Icon name="check" size={17} strokeWidth={2.25} className="mt-0.5 shrink-0" />
        <span>
          On file: {topicTitle(talk.topic ?? "")}, {fmtTime(talk.submittedAt)} by {talk.submittedByName}.
        </span>
      </p>
    );
  return (
    <div className="mt-2 flex items-start gap-2 text-[14px] leading-snug text-[#5f3b03]" data-testid="toolbox-missing">
      <Icon name="alert" size={17} className="mt-0.5 shrink-0" />
      <span>
        No toolbox talk is filed for {projectNumber} on this date. File it so the records agree.
        {canStart && (
          <Link href="/forms/new/?t=toolbox-talk" className="ml-1 font-semibold underline decoration-[#5f3b03]/40 underline-offset-4">
            Start the Toolbox Talk
          </Link>
        )}
      </span>
    </div>
  );
}

function StepDot({ done, error }: { done: boolean; error: boolean }) {
  return (
    <span
      className={cx(
        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors",
        done ? "bg-ink text-white" : error ? "shadow-[inset_0_0_0_1.5px_var(--color-bad)]" : "shadow-[inset_0_0_0_1.5px_var(--color-hair-2)]",
      )}
    >
      {done && <Icon name="check" size={13} strokeWidth={2.75} />}
    </span>
  );
}

function SaveState({ saving, savedAt }: { saving: boolean; savedAt: string | null }) {
  return (
    <p className="mt-3 flex h-5 items-center gap-1.5 text-[13.5px] text-ink-3" aria-live="polite" data-testid="autosave">
      {saving ? (
        <>
          <Spinner size={13} /> Saving on this {deviceWord()}…
        </>
      ) : savedAt ? (
        <>
          <Icon name="device" size={15} /> Saved on this {deviceWord()} · {fmtTime(savedAt)}
        </>
      ) : null}
    </p>
  );
}
