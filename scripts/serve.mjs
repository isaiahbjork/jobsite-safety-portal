// Serves out/ under the GitHub Pages base path, for e2e tests and Lighthouse.
// Usage: node scripts/serve.mjs [port]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const base = process.env.BASE_PATH ?? "/jobsite-safety-portal";
const port = Number(process.argv[2] ?? process.env.PORT ?? 4393);
const root = join(process.cwd(), "out");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".pdf": "application/pdf",
  ".woff2": "font/woff2", ".txt": "text/plain", ".ico": "image/x-icon",
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/" ) { res.writeHead(302, { location: `${base}/` }); return res.end(); }
  if (!url.pathname.startsWith(base)) { res.writeHead(404); return res.end("not found"); }
  let p = normalize(decodeURIComponent(url.pathname.slice(base.length)) || "/");
  if (p.includes("..")) { res.writeHead(400); return res.end(); }
  let file = join(root, p);
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
  } catch {
    file = join(root, "404.html");
    res.statusCode = 404;
  }
  try {
    const body = await readFile(file);
    res.setHeader("content-type", TYPES[extname(file)] ?? "application/octet-stream");
    res.setHeader("cache-control", file.endsWith("sw.js") || file.endsWith("ping.txt") ? "no-store" : "no-cache");
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("not found");
  }
}).listen(port, () => console.log(`serving out/ at http://localhost:${port}${base}/`));
