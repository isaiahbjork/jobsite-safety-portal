"use client";

// Multi-signer e-signatures. Each template slot says who signs and which sections the
// signature attests to; the engine voids a signature when those sections change.

import { useMemo, useState } from "react";
import { eachField, isApproval, namedSigner, rosterNameClash, slotApprovers, slotShown, validSignatures, type ProjectApprovers, type RosterEntry } from "@/lib/forms/engine";
import type { FormTemplate, SignatureSlot } from "@/lib/forms/schema";
import type { Employee, FormValues, Signature, Stroke } from "@/lib/data/types";
import { uuid } from "@/lib/sync/engine";
import { Icon } from "../icons";
import { Button, Checkbox, Pill, Sheet, cx, fmtDateTime } from "../ui";
import { SignatureImage, SignaturePad, strokesToPng } from "./signature-pad";

interface Signer {
  id: string | null;
  name: string;
  role: string;
}

const WHO_HINT: Record<SignatureSlot["who"], string> = {
  submitter: "You",
  supervisor: "Superintendent or PM",
  pm: "Project manager",
  crew: "Each crew member",
  worker: "The worker named",
  any: "Anyone",
};

/** "Dana Whitfield or Tom Brennan" */
export function namesOr(ids: string[], name: (id: string) => string) {
  const n = ids.map(name);
  return n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} or ${n[n.length - 1]}`;
}

/** Name on one line; role and the full signing time on the next. The role gives way before the time does. */
export function SignerLine({ sig }: { sig: Pick<Signature, "signerName" | "signerRole" | "signedAt" | "valid"> }) {
  return (
    <>
      <div className={cx("truncate text-[15px] font-semibold", !sig.valid && "text-ink-3 line-through")}>{sig.signerName}</div>
      <div className="tnum flex min-w-0 text-[13px] text-ink-3">
        {sig.signerRole && <span className="min-w-0 truncate">{sig.signerRole}&nbsp;·&nbsp;</span>}
        <span className="shrink-0 whitespace-nowrap">{fmtDateTime(sig.signedAt)}</span>
      </div>
    </>
  );
}

export function crewFromValues(template: FormTemplate, values: FormValues): string[] {
  for (const { field } of eachField(template)) if (field.type === "personnel" && Array.isArray(values[field.id])) return values[field.id] as string[];
  return [];
}

export function SignatureSlots({
  template,
  values,
  signatures,
  me,
  submitter,
  employees,
  supervisors,
  project,
  filing,
  errors,
  onAdd,
  onRemove,
  removable,
  only,
}: {
  template: FormTemplate;
  values: FormValues;
  signatures: Signature[];
  me: Employee;
  /** Whose form this is. Only they sign "submitter" slots; anyone else sees who it's waiting on. */
  submitter: { id: string; name: string };
  employees: Employee[];
  /** People on the spot who can sign "worker" and "any" slots (the crew plus the job's supervisors). */
  supervisors: string[];
  /** The project's superintendent and PM, who sign approval slots from their own sign-in. */
  project?: ProjectApprovers | null;
  /** A new form being filled in (approvals are sent after it's filed), as opposed to a filed record. */
  filing?: boolean;
  errors?: Record<string, string>;
  onAdd: (s: Signature) => void;
  onRemove?: (id: string) => void;
  /** Which signatures this person may take back (ones added in this session). */
  removable?: (s: Signature) => boolean;
  /** Limit to these slots (re-signing a submitted record). */
  only?: string[];
}) {
  const [signing, setSigning] = useState<{ slot: SignatureSlot; round: number } | null>(null);
  // The person filling the form signs their own slot, not the crew list.
  const crew = crewFromValues(template, values).filter((id) => id !== me.id);
  const slots = template.signatures.filter((s) => (!only || only.includes(s.id)) && slotShown(template, s, values, signatures));
  const roster: RosterEntry[] = useMemo(() => employees.filter((e) => e.active).map((e) => ({ id: e.id, name: `${e.firstName} ${e.lastName}` })), [employees]);

  return (
    <div className="space-y-8">
      {slots.map((slot) => {
        const valid = validSignatures(signatures, slot.id);
        const voided = signatures.filter((s) => s.slot === slot.id && !s.valid);
        const many = slot.multiple || slot.who === "crew";
        const crewLeft = slot.who === "crew" ? crew.filter((id) => !valid.some((s) => s.signerId === id)) : [];
        const crewSigned = crew.length - crewLeft.length;
        const approval = isApproval(slot);
        const approvers = approval ? slotApprovers(slot, project, submitter.id) : [];
        const byName = (id: string) => {
          const e = employees.find((x) => x.id === id);
          return e ? `${e.firstName} ${e.lastName}` : id;
        };
        // Approvals and the filer's own slot are signed from the signer's own sign-in, never handed over.
        const elsewhere = (slot.who === "submitter" && submitter.id !== me.id) || (approval && !approvers.includes(me.id));
        // A named-worker slot is signed by the person written on the form, and only them.
        const named = namedSigner(template, slot, values, roster);
        const namedBlock = !named
          ? null
          : !named.name
            ? `Fill in “${named.field}” first. ${slot.label} is signed by the person named there.`
            : slot.independent && named.id && named.id === submitter.id
              ? `${named.name} filed this form, so can’t also sign as ${slot.label.toLowerCase()}. Name the person doing the work in “${named.field}”.`
              : slot.independent && named.id && (named.id === project?.superintendentId || named.id === project?.pmId)
                ? `${named.name} approves this project’s forms, so can’t sign as ${slot.label.toLowerCase()}. Name the person doing the work in “${named.field}”.`
                : null;
        const canAdd = !elsewhere && !namedBlock && (many ? true : valid.length === 0);
        const error = errors?.[slot.id];
        return (
          <section key={slot.id} id={`sig-${slot.id}`} aria-labelledby={`sig-h-${slot.id}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h3 id={`sig-h-${slot.id}`} className="text-[17px] font-semibold tracking-[-0.01em]">
                {slot.label}
                {slot.required && <span className="ml-1 text-accent-ink">*</span>}
              </h3>
              <span className="text-[13.5px] text-ink-3">
                {many && slot.who === "crew" && crew.length ? `${crewSigned} of ${crew.length} signed` : slot.who === "submitter" && elsewhere ? submitter.name : WHO_HINT[slot.who]}
              </span>
            </div>
            <p className="mt-1 text-[14.5px] leading-snug text-ink-3">“{slot.attestation}”</p>
            {named?.name && !namedBlock && valid.length === 0 && (
              <p className="mt-1 text-[14.5px] leading-snug text-ink-2" data-testid={`named-${slot.id}`}>
                Signed by <b>{named.name}</b>, as named in “{named.field}”.
              </p>
            )}
            {namedBlock && valid.length === 0 && (
              <p className="mt-3 flex gap-2.5 rounded-[12px] bg-ink/[0.04] px-3.5 py-3 text-[14.5px] leading-snug text-ink-2" data-testid={`named-block-${slot.id}`}>
                <Icon name="pen" size={18} className="mt-0.5 shrink-0 text-ink-3" />
                <span>{namedBlock}</span>
              </p>
            )}

            {(valid.length > 0 || voided.length > 0) && (
              <ul className="mt-3 divide-y divide-hair border-y border-hair">
                {[...valid, ...voided].map((s) => (
                  <li key={s.id} className="flex items-center gap-3 py-3 sm:gap-4" data-testid="signature-row">
                    <div className="w-[112px] shrink-0 overflow-hidden sm:w-[150px]">
                      <SignatureImage sig={s} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <SignerLine sig={s} />
                      {!s.valid && (
                        <Pill tone="warn" icon="alert" className="mt-1 h-auto min-h-6 py-0.5 whitespace-normal">
                          Void: {s.invalidatedReason?.toLowerCase() ?? "information changed"}
                        </Pill>
                      )}
                    </div>
                    {onRemove && s.valid && (removable ? removable(s) : true) && (
                      <button type="button" aria-label={`Remove ${s.signerName}'s signature`} onClick={() => onRemove(s.id)} className="press flex h-11 w-11 items-center justify-center rounded-full text-ink-3 hover:text-bad">
                        <Icon name="close" size={19} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {elsewhere && valid.length === 0 && !approval && (
              <p className="mt-3 flex gap-2.5 rounded-[12px] bg-ink/[0.04] px-3.5 py-3 text-[14.5px] leading-snug text-ink-2" data-testid="waiting-on-submitter">
                <Icon name="pen" size={18} className="mt-0.5 shrink-0 text-ink-3" />
                <span>
                  Waiting on <b>{submitter.name}</b>. Only {submitter.name.split(" ")[0]} can sign this, from their own sign-in. Until then the record shows as needing signatures.
                </span>
              </p>
            )}
            {elsewhere && valid.length === 0 && approval && (
              <p className="mt-3 flex gap-2.5 rounded-[12px] bg-ink/[0.04] px-3.5 py-3 text-[14.5px] leading-snug text-ink-2" data-testid={`approval-request-${slot.id}`}>
                <Icon name="sign" size={18} className="mt-0.5 shrink-0 text-ink-3" />
                {approvers.length ? (
                  <span>
                    {filing ? "Goes to " : "Waiting on "}
                    <b>{namesOr(approvers, byName)}</b>
                    {filing ? " when you submit. " : ". "}
                    {approvers.length > 1 ? "They approve" : `${byName(approvers[0]).split(" ")[0]} approves`} from their own sign-in{filing ? "; the record shows as awaiting approval until then." : "."}
                  </span>
                ) : (
                  <span>No one can approve this yet: the project has no {slot.who === "pm" ? "PM" : "superintendent or PM"} other than the person who filed it. An administrator can set one on the project.</span>
                )}
              </p>
            )}
            {canAdd && (
              <Button
                type="button"
                variant={valid.length === 0 ? "primary" : "secondary"}
                size="lg"
                icon="pen"
                className={cx("mt-3", error && "ring-2 ring-bad ring-offset-2 ring-offset-paper")}
                onClick={() => setSigning({ slot, round: 0 })}
                data-testid={`sign-${slot.id}`}
              >
                {valid.length === 0 ? (slot.who === "submitter" ? "Sign" : approval ? "Approve and sign" : named?.name ? `Collect ${named.name.split(" ")[0]}’s signature` : "Collect signature") : slot.who === "crew" && crewLeft.length ? `Next signer (${crewLeft.length} left)` : "Add signer"}
              </Button>
            )}
            {error && <p className="mt-2 text-[14px] font-medium text-bad">{error}</p>}
          </section>
        );
      })}
      {signing && (
        <SignSheet
          key={`${signing.slot.id}-${signing.round}`}
          slot={signing.slot}
          onClose={() => setSigning(null)}
          me={me}
          employees={employees}
          crew={crew}
          supervisors={supervisors}
          roster={roster}
          named={(() => {
            const n = namedSigner(template, signing.slot, values, roster);
            if (!n?.name) return null;
            const e = n.id ? employees.find((x) => x.id === n.id) : null;
            return { id: n.id, name: e ? `${e.firstName} ${e.lastName}` : n.name, role: e?.title ?? signing.slot.label };
          })()}
          signed={signatures.filter((s) => s.valid && s.slot === signing.slot.id).map((s) => s.signerId)}
          onSign={(s) => {
            onAdd(s);
            // Pass the phone: go straight to the next crew member who hasn't signed.
            const signed = new Set([...signatures.filter((x) => x.valid && x.slot === signing.slot.id).map((x) => x.signerId), s.signerId]);
            const left = signing.slot.who === "crew" ? crew.filter((id) => !signed.has(id)) : [];
            setSigning(left.length ? { slot: signing.slot, round: signing.round + 1 } : null);
          }}
          progress={(() => {
            if (signing.slot.who !== "crew" || !crew.length) return undefined;
            const done = crew.filter((id) => signatures.some((x) => x.valid && x.slot === signing.slot.id && x.signerId === id)).length;
            // Once the crew have all signed, another signer is a visitor: no "4 of 3".
            return done < crew.length ? { done, total: crew.length } : undefined;
          })()}
        />
      )}
    </div>
  );
}

export function SignSheet({
  slot,
  onClose,
  me,
  employees,
  crew,
  supervisors,
  roster,
  named,
  signed,
  onSign,
  progress,
  confirmLabel,
}: {
  slot: SignatureSlot;
  /** The confirm button's words, when they should say more than "Sign as …" (an approval). */
  confirmLabel?: string;
  roster: RosterEntry[];
  /** A named-worker slot: the one person who signs it. */
  named: Signer | null;
  progress?: { done: number; total: number };
  onClose: () => void;
  me: Employee;
  employees: Employee[];
  crew: string[];
  supervisors: string[];
  signed: (string | null)[];
  onSign: (s: Signature) => void;
}) {
  const byId = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const asSigner = (e: Employee): Signer => ({ id: e.id, name: `${e.firstName} ${e.lastName}`, role: e.title });
  const self = slot.who === "submitter" || isApproval(slot);
  const choices: Employee[] = useMemo(() => {
    if (self || named) return [];
    const ids = slot.who === "crew" ? crew : [...crew, ...supervisors];
    return [...new Set(ids)].map((id) => byId.get(id)).filter((e): e is Employee => !!e && !signed.includes(e.id));
  }, [self, named, slot, crew, supervisors, byId, signed]);
  const [signer, setSigner] = useState<Signer | null>(() =>
    self ? asSigner(me) : named ? named : slot.who === "crew" && choices[0] ? asSigner(choices[0]) : choices.length === 1 ? asSigner(choices[0]) : null,
  );
  const [visitor, setVisitor] = useState("");
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [open, setOpen] = useState(true);
  const [typed, setTyped] = useState(false);
  const [agreed, setAgreed] = useState(false);

  // Someone on the roster signs as themselves, never as a visitor under their own name.
  const clash = !signer && visitor.trim() ? rosterNameClash(visitor, roster) : null;
  const who = signer ?? (visitor.trim() && !clash ? { id: null, name: visitor.trim().replace(/\s+/g, " "), role: "Visitor / subcontractor" } : null);
  const ready = who && (typed ? agreed : strokes.length > 0 && strokes.reduce((n, s) => n + s.points.length, 0) > 6);

  return (
    <Sheet
      open={open}
      onClose={() => {
        setOpen(false);
        setTimeout(onClose, 250);
      }}
      title={progress ? `${slot.label} · ${progress.done + 1} of ${progress.total}` : slot.label}
      footer={
        <Button
          variant="primary"
          size="lg"
          block
          icon="check"
          disabled={!ready}
          data-testid="confirm-signature"
          onClick={() => {
            if (!who) return;
            onSign({
              id: `sg-${uuid()}`,
              slot: slot.id,
              signerId: who.id,
              signerName: who.name,
              signerRole: who.role,
              signedAt: new Date().toISOString(),
              strokes: typed ? [] : strokes,
              width: 600,
              height: 400,
              image: typed ? undefined : strokesToPng(strokes),
              method: typed ? "typed" : "drawn",
              valid: true,
            });
          }}
        >
          {who ? (confirmLabel ?? `Sign as ${who.name.split(" ")[0]}`) : "Choose who is signing"}
        </Button>
      }
    >
      {/* Phones held sideways: who and what on the left, the pad on the right, so the pad is never below the fold. */}
      <div className="landscape:max-lg:grid landscape:max-lg:grid-cols-[minmax(0,1fr)_auto] landscape:max-lg:items-start landscape:max-lg:gap-x-6">
        <div className="space-y-5 landscape:max-lg:space-y-3">
          {named && (
            <p className="text-[24px] leading-tight font-semibold tracking-[-0.02em]" data-testid="current-signer">
              {named.name}
              <span className="block text-[14px] font-normal tracking-normal text-ink-3">
                Named on the form as {slot.label.toLowerCase()}. Hand the phone to {named.name.split(" ")[0]} to sign.
              </span>
            </p>
          )}
          {!self && !named && (
            <div>
              <div className="label-mono mb-2">Who is signing</div>
              {choices.length > 0 && (
                <ul className="mb-3 flex flex-wrap gap-2">
                  {choices.map((e) => {
                    const on = signer?.id === e.id;
                    return (
                      <li key={e.id}>
                        <button
                          type="button"
                          aria-pressed={on}
                          data-testid="signer-choice"
                          onClick={() => {
                            setSigner(on ? null : asSigner(e));
                            setVisitor("");
                          }}
                          className={cx(
                            "press inline-flex min-h-[48px] items-center gap-2 rounded-full px-4 text-[15px] font-medium",
                            on ? "bg-ink text-white" : "bg-surface shadow-[inset_0_0_0_1px_var(--color-hair-2)]",
                          )}
                        >
                          {on && <Icon name="check" size={16} strokeWidth={2.4} />}
                          {e.firstName} {e.lastName}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <input
                className={cx("field", clash && "ring-2 ring-bad")}
                placeholder={choices.length ? "Not on the list? Visitor or sub’s full name" : "Signer’s full name"}
                value={visitor}
                aria-label="Signer name"
                aria-invalid={!!clash}
                aria-describedby={clash ? "visitor-clash" : undefined}
                onChange={(e) => {
                  setVisitor(e.target.value);
                  setSigner(null);
                }}
              />
              {clash && (
                <p id="visitor-clash" className="mt-2 text-[14px] font-medium text-bad" data-testid="visitor-clash">
                  {clash.name} is on the company roster and signs as themselves.{slot.who === "crew" ? " Add them to the crew list on the form." : ""}
                </p>
              )}
            </div>
          )}
          {self && (
            <p className="text-[15px] text-ink-2">
              Signing as{" "}
              <b>
                {me.firstName} {me.lastName}
              </b>{" "}
              · {me.title}
            </p>
          )}
          <blockquote className="border-l-2 border-accent pl-3 text-[15.5px] leading-snug text-ink-2">{slot.attestation}</blockquote>
          {signer && slot.who === "crew" && (
            <p className="text-[24px] leading-tight font-semibold tracking-[-0.02em]" data-testid="current-signer">
              {signer.name}
              <span className="block text-[14px] font-normal tracking-normal text-ink-3">Hand the phone to {signer.name.split(" ")[0]} to sign.</span>
            </p>
          )}
        </div>
        <div className="mt-5 space-y-5 landscape:max-lg:mt-0 landscape:max-lg:w-[calc((100dvh-180px)*1.5)] landscape:max-lg:space-y-2">
          {typed ? (
            <div className="rounded-[14px] bg-surface px-4 py-4 shadow-[inset_0_0_0_1px_var(--color-hair-2)]">
              <div className="min-h-[56px] border-b border-hair-2 pb-1">{who ? <SignatureImage sig={{ signerName: who.name, valid: true }} /> : <span className="text-[15px] leading-[56px] text-ink-4">Choose who is signing</span>}</div>
              <Checkbox checked={agreed} onChange={() => setAgreed(!agreed)}>
                <span className="py-1 text-[15px] leading-snug">{who ? `I am ${who.name}. Typing my name here is my signature.` : "Typing my name here is my signature."}</span>
              </Checkbox>
            </div>
          ) : (
            <SignaturePad onChange={setStrokes} label={`Signature pad for ${slot.label}`} />
          )}
          <button
            type="button"
            className="press -mt-2 inline-flex h-11 items-center gap-1.5 rounded-full px-1 text-[14px] font-semibold text-ink-3 underline decoration-hair-2 underline-offset-4 hover:text-ink"
            onClick={() => {
              setTyped(!typed);
              setAgreed(false);
              setStrokes([]);
            }}
            data-testid="toggle-typed"
          >
            {typed ? "Draw the signature instead" : "Sign by typing instead"}
          </button>
          <p className="text-[13px] leading-snug text-ink-4 landscape:max-lg:hidden">The time is set by the app when you sign and can’t be changed. If the signed information is edited later, this signature is voided and has to be collected again.</p>
        </div>
      </div>
    </Sheet>
  );
}
