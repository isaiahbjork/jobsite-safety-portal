"use client";

// Multi-signer e-signatures. Each template slot says who signs and which sections the
// signature attests to; the engine voids a signature when those sections change.

import { useMemo, useState } from "react";
import { eachField, validSignatures } from "@/lib/forms/engine";
import type { FormTemplate, SignatureSlot } from "@/lib/forms/schema";
import type { Employee, FormValues, Signature, Stroke } from "@/lib/data/types";
import { uuid } from "@/lib/sync/engine";
import { Icon } from "../icons";
import { Button, Pill, Sheet, cx, fmtDateTime } from "../ui";
import { SignatureImage, SignaturePad, strokesToPng } from "./signature-pad";

interface Signer {
  id: string | null;
  name: string;
  role: string;
}

const WHO_HINT: Record<SignatureSlot["who"], string> = {
  submitter: "You",
  supervisor: "Supervisor",
  crew: "Each crew member",
  worker: "The worker named",
  any: "Anyone",
};

export function crewFromValues(template: FormTemplate, values: FormValues): string[] {
  for (const { field } of eachField(template)) if (field.type === "personnel" && Array.isArray(values[field.id])) return values[field.id] as string[];
  return [];
}

export function SignatureSlots({
  template,
  values,
  signatures,
  me,
  employees,
  supervisors,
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
  employees: Employee[];
  /** People who can sign supervisor slots on this project. */
  supervisors: string[];
  errors?: Record<string, string>;
  onAdd: (s: Signature) => void;
  onRemove?: (id: string) => void;
  /** Which signatures this person may take back (ones added in this session). */
  removable?: (s: Signature) => boolean;
  /** Limit to these slots (re-signing a submitted record). */
  only?: string[];
}) {
  const [signing, setSigning] = useState<SignatureSlot | null>(null);
  const crew = crewFromValues(template, values);
  const slots = template.signatures.filter((s) => !only || only.includes(s.id));

  return (
    <div className="space-y-8">
      {slots.map((slot) => {
        const valid = validSignatures(signatures, slot.id);
        const voided = signatures.filter((s) => s.slot === slot.id && !s.valid);
        const many = slot.multiple || slot.who === "crew";
        const crewLeft = slot.who === "crew" ? crew.filter((id) => !valid.some((s) => s.signerId === id)) : [];
        const canAdd = many ? true : valid.length === 0;
        const error = errors?.[slot.id];
        return (
          <section key={slot.id} id={`sig-${slot.id}`} aria-labelledby={`sig-h-${slot.id}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h3 id={`sig-h-${slot.id}`} className="text-[17px] font-semibold tracking-[-0.01em]">
                {slot.label}
                {slot.required && <span className="ml-1 text-accent-ink">*</span>}
              </h3>
              <span className="text-[13.5px] text-ink-3">
                {many && slot.who === "crew" && crew.length ? `${valid.length} of ${crew.length} signed` : WHO_HINT[slot.who]}
              </span>
            </div>
            <p className="mt-1 text-[14.5px] leading-snug text-ink-3">“{slot.attestation}”</p>

            {(valid.length > 0 || voided.length > 0) && (
              <ul className="mt-3 divide-y divide-hair border-y border-hair">
                {[...valid, ...voided].map((s) => (
                  <li key={s.id} className="flex items-center gap-4 py-2.5" data-testid="signature-row">
                    <div className="w-[150px] shrink-0 overflow-hidden">
                      <SignatureImage sig={s} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={cx("truncate text-[15px] font-semibold", !s.valid && "text-ink-3 line-through")}>{s.signerName}</div>
                      <div className="tnum truncate text-[13px] text-ink-3">
                        {s.signerRole} · {fmtDateTime(s.signedAt)}
                      </div>
                      {!s.valid && (
                        <Pill tone="warn" icon="alert" className="mt-1">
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

            {canAdd && (
              <Button
                type="button"
                variant={valid.length === 0 ? "primary" : "secondary"}
                size="lg"
                icon="pen"
                className={cx("mt-3", error && "ring-2 ring-bad ring-offset-2 ring-offset-paper")}
                onClick={() => setSigning(slot)}
                data-testid={`sign-${slot.id}`}
              >
                {valid.length === 0 ? (slot.who === "submitter" ? "Sign" : "Collect signature") : slot.who === "crew" && crewLeft.length ? `Next signer (${crewLeft.length} left)` : "Add signer"}
              </Button>
            )}
            {error && <p className="mt-2 text-[14px] font-medium text-bad">{error}</p>}
          </section>
        );
      })}
      <SignSheet
        slot={signing}
        onClose={() => setSigning(null)}
        me={me}
        employees={employees}
        crew={crew}
        supervisors={supervisors}
        signed={signatures.filter((s) => s.valid && s.slot === signing?.id).map((s) => s.signerId)}
        onSign={(s) => {
          onAdd(s);
          setSigning(null);
        }}
      />
    </div>
  );
}

function SignSheet({
  slot,
  onClose,
  me,
  employees,
  crew,
  supervisors,
  signed,
  onSign,
}: {
  slot: SignatureSlot | null;
  onClose: () => void;
  me: Employee;
  employees: Employee[];
  crew: string[];
  supervisors: string[];
  signed: (string | null)[];
  onSign: (s: Signature) => void;
}) {
  const [signer, setSigner] = useState<Signer | null>(null);
  const [visitor, setVisitor] = useState("");
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [key, setKey] = useState(0);
  const byId = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const asSigner = (e: Employee): Signer => ({ id: e.id, name: `${e.firstName} ${e.lastName}`, role: e.title });

  const choices: Employee[] = useMemo(() => {
    if (!slot || slot.who === "submitter") return [];
    const ids = slot.who === "crew" ? crew : slot.who === "supervisor" ? supervisors : [...crew, ...supervisors];
    return [...new Set(ids)].map((id) => byId.get(id)).filter((e): e is Employee => !!e && !signed.includes(e.id));
  }, [slot, crew, supervisors, byId, signed]);

  // Reset whenever a slot opens.
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (slot && openFor !== slot.id) {
    setOpenFor(slot.id);
    setStrokes([]);
    setVisitor("");
    setKey((k) => k + 1);
    setSigner(slot.who === "submitter" ? asSigner(me) : choices.length === 1 ? asSigner(choices[0]) : null);
  }
  if (!slot && openFor) setOpenFor(null);

  const who = signer ?? (visitor.trim() ? { id: null, name: visitor.trim(), role: "Visitor / subcontractor" } : null);
  const ready = who && strokes.length > 0 && strokes.reduce((n, s) => n + s.points.length, 0) > 6;

  return (
    <Sheet
      open={!!slot}
      onClose={onClose}
      title={slot?.label}
      footer={
        <Button
          variant="primary"
          size="lg"
          block
          icon="check"
          disabled={!ready}
          data-testid="confirm-signature"
          onClick={() => {
            if (!slot || !who) return;
            onSign({
              id: `sg-${uuid()}`,
              slot: slot.id,
              signerId: who.id,
              signerName: who.name,
              signerRole: who.role,
              signedAt: new Date().toISOString(),
              strokes,
              width: 600,
              height: 200,
              image: strokesToPng(strokes),
              valid: true,
            });
          }}
        >
          {who ? `Sign as ${who.name.split(" ")[0]}` : "Choose who is signing"}
        </Button>
      }
    >
      {slot && (
        <div className="space-y-5">
          {slot.who !== "submitter" && (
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
                className="field"
                placeholder={choices.length ? "Or type a name (visitor, sub)" : "Signer’s full name"}
                value={visitor}
                aria-label="Signer name"
                onChange={(e) => {
                  setVisitor(e.target.value);
                  setSigner(null);
                }}
              />
            </div>
          )}
          {slot.who === "submitter" && (
            <p className="text-[15px] text-ink-2">
              Signing as{" "}
              <b>
                {me.firstName} {me.lastName}
              </b>{" "}
              · {me.title}
            </p>
          )}
          <blockquote className="border-l-2 border-accent pl-3 text-[15.5px] leading-snug text-ink-2">{slot.attestation}</blockquote>
          <SignaturePad key={key} onChange={setStrokes} label={`Signature pad for ${slot.label}`} />
          <p className="text-[13px] leading-snug text-ink-4">The time is set by the app when you sign and can’t be changed. If the signed information is edited later, this signature is voided and has to be collected again.</p>
        </div>
      )}
    </Sheet>
  );
}
