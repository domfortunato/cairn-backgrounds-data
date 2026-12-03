// OCR an image-only PDF with Tesseract: render each page (render-pages.mjs), read it with
// the tesseract CLI, and join the pages. Deterministic, no model: the text is Tesseract's
// reading of the page, errors included. Every record made from it must be proofread
// against the page image before it leaves drafts/.
//
// Tesseract: set TESSERACT to its executable, or have `tesseract` on PATH, or install it
// in the default Windows location (winget install UB-Mannheim.TesseractOCR).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { renderPages } from "./render-pages.mjs";

const WINDOWS_DEFAULT = "C:/Program Files/Tesseract-OCR/tesseract.exe";

export function findTesseract() {
  const candidates = [process.env.TESSERACT, "tesseract", WINDOWS_DEFAULT].filter(Boolean);
  for (const bin of candidates) {
    try {
      execFileSync(bin, ["--version"], { stdio: "ignore" });
      return bin;
    } catch {
      // try the next one
    }
  }
  throw new Error("Tesseract not found. Install it (winget install UB-Mannheim.TesseractOCR, apt install tesseract-ocr, brew install tesseract) or set TESSERACT.");
}

/**
 * @param {string} file  path to a PDF
 * @param {{ pages?: [number, number], scale?: number, psm?: number }} opts
 *   scale 4.17 renders at about 300 dpi; psm 6 (one uniform block of text) reads these
 *   single-column rulebook pages best.
 * @returns {Promise<{ text: string, pages: number }>}  pages joined with "<!-- page N -->" lines
 */
export async function ocrPdf(file, { pages, scale = 4.17, psm = 6 } = {}) {
  const bin = findTesseract();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cbd-ocr-"));
  try {
    const { pages: total, files } = await renderPages(file, { out: dir, pages, scale });
    const parts = files.map((png) => {
      const n = Number(path.basename(png).match(/(\d+)/)[1]);
      const text = execFileSync(bin, [png, "stdout", "--psm", String(psm)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024 });
      return `<!-- page ${n} -->\n${tidyPage(text)}`;
    });
    return { text: parts.join("\n"), pages: total };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Drop a page's running header (an all-caps first line) and its page number (a lone number last). */
function tidyPage(text) {
  const lines = text.replace(/\r\n/g, "\n").replace(/\f/g, "").split("\n");
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  if (lines.length && /^[A-Z][A-Z &'-]{6,}$/.test(lines[0].trim())) lines.shift();
  if (lines.length && /^\d{1,3}$/.test(lines.at(-1).trim())) lines.pop();
  return lines.join("\n");
}
