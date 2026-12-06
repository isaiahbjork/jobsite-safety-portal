// One PDF per record, built in the browser with pdf-lib. Works offline, same output everywhere.
// Layout: letter size, header with company and record number, the locked system context,
// every visible section, photos, signatures (including voided ones, struck through), and a
// footer with the version and page numbers.

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";
import { RECORD_STATE_LABEL, actionTitle, cellText, checklistLabels, completionStatus, formatValue, isEmpty, isVisible, recordState, type Lookups } from "../forms/engine";
import type { ChecklistAnswer, FormTemplate, TableRow } from "../forms/schema";
import type { Attachment, CorrectiveAction, Signature, Submission, SubmissionVersion } from "../data/types";

const PAGE = { w: 612, h: 792 };
const M = 48;
const INK = rgb(0.078, 0.082, 0.094);
const INK3 = rgb(0.39, 0.4, 0.43);
const HAIR = rgb(0.85, 0.84, 0.81);
const ACCENT = rgb(0.95, 0.376, 0.114);
const OK = rgb(0.09, 0.45, 0.29);
const BAD = rgb(0.73, 0.22, 0.16);
const WARN = rgb(0.58, 0.36, 0.02);
const TONE = { ok: OK, warn: WARN, bad: BAD } as const;

export interface PdfOptions {
  company: string;
  lookups: Lookups;
  getMedia: (id: string) => Promise<Blob | null>;
  /** Render a prior version instead of the current one. */
  version?: { version: number; values: Submission["values"]; signatures: Signature[]; attachments: Attachment[]; editedAt: string; editedByName: string };
  /** Revision history, printed as an audit trail at the end. */
  history?: SubmissionVersion[];
  /** The record's corrective actions as they stand now (current version only): printed in place of the table rows. */
  actions?: CorrectiveAction[];
}

/** pdf-lib's standard fonts are WinAnsi. Map what we can, drop the rest. */
function clean(s: string) {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/±/g, "+/-")
    .replace(/[^\x20-\x7e -ÿ\n]/g, "");
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of clean(text).split("\n")) {
    const words = para.split(/\s+/);
    let line = "";
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(test, size) <= width) line = test;
      else {
        if (line) out.push(line);
        // Hard-break a single word longer than the line.
        let word = w;
        while (font.widthOfTextAtSize(word, size) > width) {
          let i = word.length;
          while (i > 1 && font.widthOfTextAtSize(word.slice(0, i), size) > width) i--;
          out.push(word.slice(0, i));
          word = word.slice(i);
        }
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

class Writer {
  doc: PDFDocument;
  page!: PDFPage;
  y = 0;
  constructor(
    doc: PDFDocument,
    public f: { reg: PDFFont; bold: PDFFont; mono: PDFFont; ital: PDFFont },
    private header: string,
  ) {
    this.doc = doc;
    this.newPage();
  }
  newPage() {
    this.page = this.doc.addPage([PAGE.w, PAGE.h]);
    this.y = PAGE.h - M;
    if (this.doc.getPageCount() > 1) {
      this.page.drawText(clean(this.header), { x: M, y: PAGE.h - 30, size: 8, font: this.f.reg, color: INK3 });
      this.y = PAGE.h - 52;
    }
  }
  need(h: number) {
    if (this.y - h < M + 24) this.newPage();
  }
  text(s: string, opts: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; x?: number; width?: number; lh?: number } = {}) {
    const size = opts.size ?? 10;
    const font = opts.font ?? this.f.reg;
    const x = opts.x ?? M;
    const width = opts.width ?? PAGE.w - M - x;
    const lh = opts.lh ?? size * 1.35;
    for (const line of wrap(s, font, size, width)) {
      this.need(lh);
      this.page.drawText(line, { x, y: this.y - size, size, font, color: opts.color ?? INK });
      this.y -= lh;
    }
  }
  rule(color = HAIR, gap = 8) {
    this.need(gap * 2);
    this.y -= gap;
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: PAGE.w - M, y: this.y }, thickness: 0.6, color });
    this.y -= gap;
  }
  /** Label on the left, value wrapped on the right. */
  row(label: string, value: string, opts: { valueColor?: ReturnType<typeof rgb>; bold?: boolean } = {}) {
    const lw = 170;
    const labelLines = wrap(label, this.f.reg, 9, lw - 12);
    const valueLines = wrap(value || "-", opts.bold ? this.f.bold : this.f.reg, 10, PAGE.w - M * 2 - lw);
    const h = Math.max(labelLines.length * 12, valueLines.length * 13.5) + 6;
    this.need(h);
    const top = this.y;
    labelLines.forEach((l, i) => this.page.drawText(l, { x: M, y: top - 9 - i * 12, size: 9, font: this.f.reg, color: INK3 }));
    valueLines.forEach((l, i) => this.page.drawText(l, { x: M + lw, y: top - 10 - i * 13.5, size: 10, font: opts.bold ? this.f.bold : this.f.reg, color: opts.valueColor ?? INK }));
    this.y = top - h;
  }
}

async function embed(doc: PDFDocument, blob: Blob): Promise<PDFImage | null> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  try {
    if (blob.type === "image/png") return await doc.embedPng(bytes);
    if (blob.type === "image/jpeg" || blob.type === "image/jpg") return await doc.embedJpg(bytes);
  } catch {
    return null;
  }
  return null;
}

function dataUrlBytes(url: string) {
  const b64 = url.split(",")[1] ?? "";
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function fmtDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function pdfFileName(s: Submission, template: FormTemplate, version?: number) {
  return `${s.context.project.number}_${s.formDate}_${template.code}_${s.id.slice(-8)}${version ? `_v${version}` : ""}.pdf`;
}

export async function buildFormPdf(s: Submission, template: FormTemplate, opts: PdfOptions): Promise<Uint8Array> {
  const values = opts.version?.values ?? s.values;
  const signatures = opts.version?.signatures ?? s.signatures;
  const attachments = opts.version?.attachments ?? s.attachments;
  const version = opts.version?.version ?? s.version;

  const doc = await PDFDocument.create();
  doc.setTitle(`${template.name} ${s.context.project.number} ${s.formDate}`);
  doc.setAuthor(s.submittedByName);
  doc.setCreator(opts.company);
  doc.setProducer("Halvard Field");
  const f = {
    reg: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    mono: await doc.embedFont(StandardFonts.Courier),
    ital: await doc.embedFont(StandardFonts.HelveticaOblique),
  };
  const w = new Writer(doc, f, `${template.name} · ${s.context.project.number} · ${s.formDate} · record ${s.id}`);

  // Header
  w.page.drawRectangle({ x: M, y: PAGE.h - M - 22, width: 22, height: 22, color: INK });
  w.page.drawRectangle({ x: M + 4, y: PAGE.h - M - 13.5, width: 14, height: 5, color: ACCENT });
  w.page.drawText(clean(opts.company.toUpperCase()), { x: M + 32, y: PAGE.h - M - 15, size: 9, font: f.bold, color: INK });
  const idText = `${template.code} · ${s.id}`;
  w.page.drawText(clean(idText), { x: PAGE.w - M - f.mono.widthOfTextAtSize(idText, 8.5), y: PAGE.h - M - 15, size: 8.5, font: f.mono, color: INK3 });
  w.y = PAGE.h - M - 44;
  w.text(template.name, { size: 22, font: f.bold, lh: 26 });
  w.text(`${s.context.project.number} ${s.context.project.name} · ${s.context.project.address}`, { size: 10.5, color: INK3 });
  // The same words as the app and the CSVs.
  const state = opts.version ? recordState(template, { status: completionStatus(template, signatures, values), signatures, values }) : recordState(template, s);
  const status = RECORD_STATE_LABEL[state];
  w.y -= 4;
  w.text(`Version ${version}${opts.version ? " (prior version)" : ""} · ${status}`, { size: 9.5, font: f.bold, color: state === "complete" ? OK : state === "awaiting_approval" ? WARN : BAD });
  w.rule(INK, 10);

  // System context
  w.text("CAPTURED BY THE SYSTEM", { size: 8, font: f.bold, color: INK3 });
  w.y -= 4;
  const c = s.context;
  w.row("Filled by", `${c.employee.name} (#${c.employee.number}), ${c.employee.title}`);
  w.row("Started", fmt(c.startedAt));
  w.row("Submitted", fmt(s.submittedAt));
  w.row("Form date", new Date(`${s.formDate}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }));
  if (c.gps) w.row("Location", `${c.gps.lat.toFixed(5)}, ${c.gps.lng.toFixed(5)}${c.gps.source === "device" ? (c.gps.accuracyM ? ` (+/-${c.gps.accuracyM} m)` : "") : " (project address)"}`);
  if (c.weather) w.row("Weather", c.weather.tempF === null ? c.weather.description : `${c.weather.tempF}°F, ${c.weather.description}${c.weather.windMph !== null ? `, wind ${c.weather.windMph} mph` : ""}${c.weather.humidity !== null ? `, ${c.weather.humidity}% humidity` : ""}`);
  w.row("Superintendent / PM", `${c.project.superintendent} / ${c.project.pm}`);
  if (s.revisedAt) w.row("Last revised", `${fmt(s.revisedAt)} by ${s.revisedByName}`);

  // Sections
  const photoIds: string[] = [];
  /** After photos from closed corrective actions: not attachments of the record, but printed with its photos. */
  const extra: Attachment[] = [];
  for (const section of template.sections) {
    const fields = section.fields.filter((fl) => isVisible(fl, values) && fl.type !== "info");
    if (!fields.length) continue;
    w.y -= 10;
    w.need(40);
    w.text(section.title.toUpperCase(), { size: 8.5, font: f.bold, color: INK3 });
    w.rule(HAIR, 4);
    for (const field of fields) {
      const v = values[field.id];
      if (field.type === "photos" || field.type === "files") {
        const ids = (v as string[]) ?? [];
        if (field.type === "photos") photoIds.push(...ids);
        const names = ids.map((id) => attachments.find((a) => a.id === id)?.name ?? id);
        w.row(field.label, ids.length ? (field.type === "photos" ? `${ids.length} photo${ids.length === 1 ? "" : "s"} (see Photos)` : names.join(", ")) : "-");
        continue;
      }
      if (field.type === "checklist") {
        const answers = (v as Record<string, ChecklistAnswer>) ?? {};
        const labels = checklistLabels(field);
        // A checklist named like its section doesn't print its name twice.
        if (field.label.toLowerCase() !== section.title.toLowerCase()) w.text(field.label, { size: 9.5, font: f.bold });
        w.y -= 2;
        for (const item of field.items) {
          const a = answers[item.id];
          const r = a?.r ? labels[a.r] : "-";
          w.row(`  ${item.label}`, `${r}${a?.note ? ` - ${a.note}` : ""}${a?.photos?.length ? ` (${a.photos.length} photo${a.photos.length === 1 ? "" : "s"})` : ""}`, { valueColor: a?.r === "fail" ? BAD : a?.r === "pass" ? OK : INK3, bold: a?.r === "fail" });
          if (a?.photos?.length) photoIds.push(...a.photos);
        }
        continue;
      }
      if (field.type === "table" && field.actionsForFailed && opts.actions && !opts.version) {
        // Corrective actions as they stand now: who has it, when it's due, and how it was closed.
        const acts = opts.actions;
        const open = acts.filter((a) => a.status === "open").length;
        w.text(`${field.label}${acts.length ? ` · ${open ? `${open} open` : "all closed"}` : ""}`, { size: 9.5, font: f.bold });
        if (!acts.length) {
          w.text("None", { size: 10, color: INK3 });
          continue;
        }
        const totalW = PAGE.w - M * 2;
        const widths = [0.44, 0.2, 0.12, 0.24].map((x) => x * totalW);
        const xs = widths.map((_, i) => M + widths.slice(0, i).reduce((a, b) => a + b, 0));
        w.need(30);
        w.y -= 4;
        ["Issue", "Assigned to", "Due", "Status"].forEach((h, i) => w.page.drawText(h, { x: xs[i], y: w.y - 8, size: 8, font: f.bold, color: INK3 }));
        w.y -= 12;
        w.page.drawLine({ start: { x: M, y: w.y }, end: { x: PAGE.w - M, y: w.y }, thickness: 0.5, color: HAIR });
        const today = new Date().toISOString().slice(0, 10);
        for (const a of acts) {
          const late = a.status === "open" && !!a.due && a.due < today;
          const st = a.status === "closed" ? `Closed ${a.closedAt ? fmtDay(a.closedAt) : ""}${a.closedByName ? ` by ${a.closedByName}` : ""}` : late ? "Overdue" : "Open";
          const cells = [a.note ? `${actionTitle(a)}\n${a.note}` : actionTitle(a), a.ownerId ? opts.lookups.employeeName(a.ownerId) : "-", a.due ? fmtDay(`${a.due}T12:00:00`) : "-", st].map((t, i) => wrap(t || "-", f.reg, 9, widths[i] - 8));
          const closeLines = a.status === "closed" && a.closeNote ? wrap(`What was done: ${a.closeNote}${a.closePhotos.length ? ` (${a.closePhotos.length} after photo${a.closePhotos.length === 1 ? "" : "s"}, see Photos)` : ""}`, f.ital, 8.5, totalW - 8) : [];
          const h = Math.max(...cells.map((l) => l.length)) * 12 + 6 + closeLines.length * 11;
          w.need(h);
          const top = w.y;
          cells.forEach((lines, i) =>
            lines.forEach((l, k) =>
              w.page.drawText(l, { x: xs[i], y: top - 11 - k * 12, size: 9, font: i === 3 ? f.bold : f.reg, color: i === 3 ? (a.status === "closed" ? OK : late ? BAD : WARN) : INK }),
            ),
          );
          const base = top - Math.max(...cells.map((l) => l.length)) * 12 - 6;
          closeLines.forEach((l, k) => w.page.drawText(l, { x: xs[0], y: base - 6 - k * 11, size: 8.5, font: f.ital, color: INK3 }));
          for (const p of a.closePhotos) {
            photoIds.push(p.id);
            extra.push({ ...p, name: `After: ${actionTitle(a).slice(0, 40)}` });
          }
          w.y = top - h;
          w.page.drawLine({ start: { x: M, y: w.y }, end: { x: PAGE.w - M, y: w.y }, thickness: 0.4, color: HAIR });
        }
        w.y -= 6;
        continue;
      }
      if (field.type === "table") {
        const rows = (v as TableRow[]) ?? [];
        w.text(field.label, { size: 9.5, font: f.bold });
        if (!rows.length) {
          w.text("None", { size: 10, color: INK3 });
          continue;
        }
        // Real columns: widths by share of the content, numbers narrow.
        const cols = field.columns;
        const toned = (c: (typeof cols)[number]) => c.type === "select" && !!c.options?.length && c.options.every((o) => o.tone);
        const weights = cols.map((c) => (c.type === "number" || toned(c) ? 0.6 : c.type === "textarea" ? 1.8 : 1.4));
        const totalW = PAGE.w - M * 2;
        const widths = weights.map((x) => (x / weights.reduce((a, b) => a + b, 0)) * totalW);
        const xs = widths.map((_, i) => M + widths.slice(0, i).reduce((a, b) => a + b, 0));
        w.need(30);
        w.y -= 4;
        cols.forEach((c, i) => w.page.drawText(clean(c.label + (c.unit ? ` (${c.unit})` : "")), { x: xs[i], y: w.y - 8, size: 8, font: f.bold, color: INK3 }));
        w.y -= 12;
        w.page.drawLine({ start: { x: M, y: w.y }, end: { x: PAGE.w - M, y: w.y }, thickness: 0.5, color: HAIR });
        for (const r of rows) {
          const cells = cols.map((c, i) => {
            const raw = String(r[c.id] ?? "").trim();
            const shown = cellText(c, raw, opts.lookups);
            return wrap(shown || "-", f.reg, 9, widths[i] - 8);
          });
          const h = Math.max(...cells.map((l) => l.length)) * 12 + 6;
          w.need(h);
          const top = w.y;
          cells.forEach((lines, i) => {
            // A risk level prints in its colour, bold, like the badge on screen.
            const tone = toned(cols[i]) ? cols[i].options?.find((o) => o.value === String(r[cols[i].id] ?? ""))?.tone : undefined;
            lines.forEach((l, k) => w.page.drawText(l, { x: xs[i], y: top - 11 - k * 12, size: 9, font: tone ? f.bold : f.reg, color: tone ? TONE[tone] : INK }));
          });
          w.y = top - h;
          w.page.drawLine({ start: { x: M, y: w.y }, end: { x: PAGE.w - M, y: w.y }, thickness: 0.4, color: HAIR });
        }
        w.y -= 6;
        continue;
      }
      if (field.type === "topic") {
        w.row(field.label, isEmpty(field, v) ? "-" : opts.lookups.topicTitle(String(v)), { bold: true });
        continue;
      }
      w.row(field.label, formatValue(template, field, v, values, opts.lookups));
    }
  }

  // Photos, two per row.
  if (photoIds.length) {
    w.y -= 10;
    w.need(60);
    w.text("PHOTOS", { size: 8.5, font: f.bold, color: INK3 });
    w.rule(HAIR, 4);
    const colW = (PAGE.w - M * 2 - 16) / 2;
    let col = 0;
    let rowH = 0;
    for (const id of photoIds) {
      const blob = await opts.getMedia(id);
      const img = blob ? await embed(doc, blob) : null;
      const a = attachments.find((x) => x.id === id) ?? extra.find((x) => x.id === id);
      if (!img) {
        w.text(`Photo ${a?.name ?? id} not available on this device`, { size: 9, color: INK3 });
        continue;
      }
      const scale = Math.min(colW / img.width, 200 / img.height);
      const iw = img.width * scale;
      const ih = img.height * scale;
      if (col === 0) {
        w.need(ih + 22);
        rowH = 0;
      }
      const x = M + col * (colW + 16);
      w.page.drawImage(img, { x, y: w.y - ih, width: iw, height: ih });
      w.page.drawText(clean(`${a?.name ?? ""}  ${a ? fmt(a.takenAt) : ""}`).slice(0, 70), { x, y: w.y - ih - 11, size: 7.5, font: f.reg, color: INK3 });
      rowH = Math.max(rowH, ih + 20);
      col++;
      if (col === 2) {
        w.y -= rowH;
        col = 0;
      }
    }
    if (col) w.y -= rowH;
  }

  // Signatures
  w.y -= 12;
  w.need(80);
  w.text("SIGNATURES", { size: 8.5, font: f.bold, color: INK3 });
  w.rule(HAIR, 4);
  for (const slot of template.signatures) {
    const list = signatures.filter((x) => x.slot === slot.id);
    w.need(30);
    w.text(`${slot.label}${slot.required ? " (required)" : ""}`, { size: 10, font: f.bold });
    w.text(`"${slot.attestation}"`, { size: 8.5, font: f.ital, color: INK3 });
    if (!list.length) {
      w.text("Not signed", { size: 9.5, color: slot.required ? BAD : INK3 });
      w.y -= 4;
      continue;
    }
    for (const sig of list) {
      w.need(52);
      const top = w.y;
      if (sig.image) {
        try {
          const img = await doc.embedPng(dataUrlBytes(sig.image));
          const scale = Math.min(150 / img.width, 42 / img.height);
          w.page.drawImage(img, { x: M, y: top - 44, width: img.width * scale, height: img.height * scale, opacity: sig.valid ? 1 : 0.35 });
        } catch {
          w.page.drawText(clean(sig.signerName), { x: M, y: top - 30, size: 15, font: f.ital, color: INK, opacity: sig.valid ? 1 : 0.35 });
        }
      } else {
        w.page.drawText(clean(sig.signerName), { x: M, y: top - 30, size: 15, font: f.ital, color: INK, opacity: sig.valid ? 1 : 0.35 });
      }
      w.page.drawLine({ start: { x: M, y: top - 46 }, end: { x: M + 160, y: top - 46 }, thickness: 0.5, color: HAIR });
      const tx = M + 180;
      w.page.drawText(clean(sig.signerName), { x: tx, y: top - 14, size: 10, font: f.bold, color: sig.valid ? INK : INK3 });
      w.page.drawText(clean(`${sig.signerRole} · signed ${fmt(sig.signedAt)}`), { x: tx, y: top - 27, size: 8.5, font: f.reg, color: INK3 });
      if (!sig.valid) {
        const nameW = f.bold.widthOfTextAtSize(clean(sig.signerName), 10);
        w.page.drawLine({ start: { x: tx, y: top - 10.5 }, end: { x: tx + nameW, y: top - 10.5 }, thickness: 0.8, color: BAD });
        w.page.drawText(clean(`VOID - ${sig.invalidatedReason ?? "information changed"}${sig.invalidatedAt ? `, ${fmt(sig.invalidatedAt)}` : ""}`), { x: tx, y: top - 40, size: 8, font: f.bold, color: BAD });
      }
      w.y = top - 56;
    }
  }

  // Audit trail: who changed what, when and why, and the signatures added along the way (approvals, re-signing).
  const history = (opts.history ?? []).filter((h) => h.version > 1 || h.kind === "signature");
  if (history.length) {
    w.y -= 12;
    w.need(60);
    w.text("HISTORY", { size: 8.5, font: f.bold, color: INK3 });
    w.rule(HAIR, 4);
    w.row("Version 1", `Submitted ${fmt(s.submittedAt)} by ${s.submittedByName}`);
    for (const h of history) {
      if (h.kind === "signature") {
        w.row(h.reason.startsWith("Approved") ? "Approved" : h.reason.startsWith("Re-signed") ? "Re-signed" : "Signed", `${fmt(h.editedAt)} by ${h.editedByName}: ${h.reason}`);
        continue;
      }
      w.row(`Version ${h.version}`, `${fmt(h.editedAt)} by ${h.editedByName}: ${h.reason}${h.invalidatedSignatureIds.length ? ` (voided ${h.invalidatedSignatureIds.length} signature${h.invalidatedSignatureIds.length === 1 ? "" : "s"})` : ""}`, { bold: true });
      for (const c of h.changes.slice(0, 40)) w.row(`  ${c.label}`, `${c.before}  ->  ${c.after}`);
      if (h.changes.length > 40) w.row("", `+${h.changes.length - 40} more changes`);
    }
  }

  // Footer on every page.
  const pages = doc.getPages();
  const generated = `Generated ${fmt(new Date().toISOString())} · version ${version} · submitted timestamps are set by the system and cannot be edited`;
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 34 }, end: { x: PAGE.w - M, y: 34 }, thickness: 0.5, color: HAIR });
    p.drawText(clean(generated), { x: M, y: 22, size: 7, font: f.reg, color: INK3 });
    const n = `${i + 1} / ${pages.length}`;
    p.drawText(n, { x: PAGE.w - M - f.reg.widthOfTextAtSize(n, 7.5), y: 22, size: 7.5, font: f.reg, color: INK3 });
  });

  return doc.save();
}

export function downloadBytes(bytes: Uint8Array | Blob, name: string, type = "application/pdf") {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
