#!/usr/bin/env node
/**
 * Render PDF pages to PNG, for OCR (an image-only PDF has no text to extract) and for
 * proofreading drafts against the page.
 *
 *   node tools/import/render-pages.mjs <file.pdf> --out <dir> [--pages 3-9] [--scale 3]
 *
 * Writes <dir>/page-NNN.png. Page images can contain art that is not under the text
 * licence: keep them out of the repository and the website (drafts/ is git-ignored).
 * Uses pdfjs-dist and its @napi-rs/canvas dependency; nothing else to install.
 */
import fs from "node:fs";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";

/**
 * @returns {Promise<{ pages: number, files: string[] }>}
 */
export async function renderPages(file, { out, pages, scale = 3 } = {}) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(fs.readFileSync(file));
  const doc = await getDocument({ data, disableFontFace: true, isEvalSupported: false, verbosity: 0 }).promise;
  const [from, to] = pages ?? [1, doc.numPages];
  fs.mkdirSync(out, { recursive: true });
  const files = [];
  for (let n = from; n <= Math.min(to, doc.numPages); n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const target = path.join(out, `page-${String(n).padStart(3, "0")}.png`);
    fs.writeFileSync(target, await canvas.encode("png"));
    files.push(target);
    page.cleanup();
  }
  return { pages: doc.numPages, files };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  const out = opt("--out");
  if (!file || !out) {
    console.error("usage: node tools/import/render-pages.mjs <file.pdf> --out <dir> [--pages 3-9] [--scale 3]");
    process.exit(2);
  }
  const range = opt("--pages")?.split("-").map(Number);
  const { pages, files } = await renderPages(path.resolve(file), {
    out: path.resolve(out),
    pages: range ? [range[0], range[1] ?? range[0]] : undefined,
    scale: Number(opt("--scale") ?? 3),
  });
  console.log(`Rendered ${files.length} of ${pages} page(s) to ${path.resolve(out)}`);
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/").replace(/^\//, "")}`) main();
