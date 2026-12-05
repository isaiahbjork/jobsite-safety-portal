// Builds the safety library PDFs for the test company from src/lib/data/library.json.
// Run: node scripts/make-seed-docs.mjs  (outputs in public/library are committed)
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const docs = JSON.parse(readFileSync(`${root}src/lib/data/library.json`, "utf8"));
const INK = rgb(0.086, 0.094, 0.106);
const MUTED = rgb(0.42, 0.43, 0.45);
const HAIR = rgb(0.87, 0.86, 0.83);
const ORANGE = rgb(0.949, 0.376, 0.114);
const BONE = rgb(0.953, 0.941, 0.91);
const CAT = { manual: "SAFETY MANUAL", sds: "SAFETY DATA SHEET", policy: "POLICY", emergency: "EMERGENCY PROCEDURE", training: "TRAINING" };

function wrap(text, font, size, width) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function drawMark(page, x, y, s) {
  // y is the bottom of the 512-unit box
  const r = (rx, ry, w, h, color, opacity = 1) => page.drawRectangle({ x: x + rx * s, y: y + (512 - ry - h) * s, width: w * s, height: h * s, color, opacity });
  r(0, 0, 512, 512, INK);
  r(132, 120, 70, 272, BONE);
  r(310, 120, 70, 272, BONE);
  r(104, 222, 304, 68, ORANGE);
  r(221, 238, 70, 36, INK);
}

const clean = (t) => t.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/–|—/g, "-").replace(/°/g, " deg ");

const manifest = [];
for (const d of docs) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(d.title);
  pdf.setAuthor("Halvard Construction");
  pdf.setSubject(d.description);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const W = 612, H = 792, M = 56;
  let page, y;
  const pages = [];
  const newPage = () => {
    page = pdf.addPage([W, H]);
    pages.push(page);
    drawMark(page, M, H - M - 22, 22 / 512);
    page.drawText("HALVARD CONSTRUCTION", { x: M + 32, y: H - M - 15, size: 8.5, font: bold, color: INK, characterSpacing: 1.2 });
    page.drawText(CAT[d.category], { x: W - M - mono.widthOfTextAtSize(CAT[d.category], 8), y: H - M - 15, size: 8, font: mono, color: MUTED });
    page.drawLine({ start: { x: M, y: H - M - 34 }, end: { x: W - M, y: H - M - 34 }, thickness: 0.6, color: HAIR });
    y = H - M - 70;
  };
  newPage();
  // Title block
  for (const line of wrap(clean(d.title), bold, 26, W - M * 2)) {
    page.drawText(line, { x: M, y, size: 26, font: bold, color: INK });
    y -= 31;
  }
  y -= 4;
  for (const line of wrap(clean(d.description), regular, 11.5, W - M * 2 - 60)) {
    page.drawText(line, { x: M, y, size: 11.5, font: regular, color: MUTED });
    y -= 16;
  }
  y -= 10;
  const meta = `Effective ${d.updated.slice(0, 10)}   ·   Document ${d.id.replace("doc-", "").toUpperCase()}`;
  page.drawText(clean(meta), { x: M, y, size: 8, font: mono, color: MUTED });
  y -= 14;
  page.drawRectangle({ x: M, y, width: 28, height: 3, color: ORANGE });
  y -= 34;

  for (const [heading, body] of d.sections) {
    const lines = wrap(clean(body), regular, 10.5, W - M * 2);
    if (y - 22 - lines.length * 15 < M + 40) newPage();
    page.drawText(clean(heading), { x: M, y, size: 13, font: bold, color: INK });
    y -= 20;
    for (const line of lines) {
      if (y < M + 40) newPage();
      page.drawText(line, { x: M, y, size: 10.5, font: regular, color: INK, lineHeight: 15 });
      y -= 15;
    }
    y -= 16;
  }
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: M }, end: { x: W - M, y: M }, thickness: 0.6, color: HAIR });
    p.drawText("Halvard Construction  ·  Sample company, test data", { x: M, y: M - 16, size: 7.5, font: regular, color: MUTED });
    const n = `${i + 1} / ${pages.length}`;
    p.drawText(n, { x: W - M - mono.widthOfTextAtSize(n, 7.5), y: M - 16, size: 7.5, font: mono, color: MUTED });
  });
  const bytes = await pdf.save();
  writeFileSync(`${root}public/library/${d.file}`, bytes);
  d.size = bytes.length;
  d.pages = pages.length;
  manifest.push(d.file);
}
writeFileSync(`${root}src/lib/data/library.json`, JSON.stringify(docs, null, 2) + "\n");
console.log("wrote", manifest.length, "documents");
