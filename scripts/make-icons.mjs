// Renders the app icon, maskable icon, favicon and iOS launch screens from one SVG mark.
// Run: node scripts/make-icons.mjs  (outputs are committed; sharp is a dev dependency)
import sharp from "sharp";
import { writeFileSync } from "node:fs";

const INK = "#16181B";
const BONE = "#F3F0E8";
const ORANGE = "#F2601D";

// The mark: an H whose crossbar is a level vial, bubble centred. Plumb and level.
const mark = (s = 1, ox = 0, oy = 0) => `
  <g transform="translate(${ox} ${oy}) scale(${s})">
    <rect x="132" y="120" width="70" height="272" rx="8" fill="${BONE}"/>
    <rect x="310" y="120" width="70" height="272" rx="8" fill="${BONE}"/>
    <rect x="104" y="222" width="304" height="68" rx="34" fill="${ORANGE}"/>
    <rect x="221" y="238" width="70" height="36" rx="18" fill="${INK}"/>
    <rect x="203" y="234" width="6" height="44" rx="3" fill="${INK}" opacity=".55"/>
    <rect x="303" y="234" width="6" height="44" rx="3" fill="${INK}" opacity=".55"/>
  </g>`;

const icon = (size, { pad = 0 } = {}) => {
  const s = (512 - pad * 2) / 512;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
    <rect width="512" height="512" fill="${INK}"/>${mark(s, pad, pad)}</svg>`;
};

const out = (p) => new URL(`../public/${p}`, import.meta.url).pathname;

await sharp(Buffer.from(icon(512))).png().toFile(out("icons/icon-512.png"));
await sharp(Buffer.from(icon(512))).resize(192).png().toFile(out("icons/icon-192.png"));
// Maskable: keep the mark inside the 80% safe zone.
await sharp(Buffer.from(icon(512, { pad: 56 }))).png().toFile(out("icons/maskable-512.png"));
await sharp(Buffer.from(icon(512, { pad: 40 }))).resize(180).png().toFile(out("icons/apple-touch-icon.png"));
await sharp(Buffer.from(icon(512))).resize(32).png().toFile(out("icons/favicon-32.png"));

// Favicon SVG with rounded corners.
writeFileSync(
  out("icons/favicon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${INK}"/>${mark()}</svg>`,
);

// iOS launch screens (portrait), [width, height, cssW, cssH, dpr]
const SPLASH = [
  [1290, 2796, 430, 932, 3],
  [1179, 2556, 393, 852, 3],
  [1170, 2532, 390, 844, 3],
  [1284, 2778, 428, 926, 3],
  [1125, 2436, 375, 812, 3],
  [1242, 2688, 414, 896, 3],
  [828, 1792, 414, 896, 2],
  [750, 1334, 375, 667, 2],
];
const links = [];
for (const [w, h, cw, ch, dpr] of SPLASH) {
  const m = 0.42 * dpr; // mark at ~215 css px
  const markPx = 512 * m;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect width="${w}" height="${h}" fill="${INK}"/>
    ${mark(m, (w - markPx) / 2, h * 0.45 - 256 * m)}
    <text x="${w / 2}" y="${h * 0.45 + 136 * m + 58 * dpr}" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial" font-weight="700" font-size="${26 * dpr}" letter-spacing="${-0.3 * dpr}" fill="${BONE}">Halvard Field</text>
    <text x="${w / 2}" y="${h - 56 * dpr}" text-anchor="middle" font-family="Menlo, monospace" font-size="${10.5 * dpr}" letter-spacing="${1.6 * dpr}" fill="${BONE}" fill-opacity="0.5">HALVARD CONSTRUCTION</text>
  </svg>`;
  const name = `splash-${w}x${h}.png`;
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out(`splash/${name}`));
  links.push({ href: `splash/${name}`, media: `(device-width: ${cw}px) and (device-height: ${ch}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)` });
}
writeFileSync(new URL("../src/lib/splash.json", import.meta.url), JSON.stringify(links, null, 2));
console.log("icons and", links.length, "splash screens written");
