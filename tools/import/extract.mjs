// Turn a PDF or markdown file into draft records (no licence or attribution yet).
// Shared by import.mjs (drafts for review) and the seed script.
import fs from "node:fs";
import { plain, slugify } from "../lib/text.mjs";
import { extractPdf } from "./pdf.mjs";
import { parse2e } from "./parse-2e.mjs";
import { parseBarebones } from "./parse-barebones.mjs";
import { parseLiminalHorror } from "./parse-liminal-horror.mjs";
import { parseGlowburn } from "./parse-glowburn.mjs";
import { ocrPdf } from "./ocr.mjs";

/**
 * @param {string} input  path to a .pdf or .md file
 * @param {{format?: string, ocr?: boolean, pages?: [number, number], columns?: number, keepEmphasis?: boolean}} opts
 * @returns {Promise<{markdown: string, drafts: {kind: string, record: object, todos: string[]}[]}>}
 */
export async function importFile(input, { format = "2e", pages, columns, keepEmphasis, ocr = false } = {}) {
  const isPdf = /\.pdf$/i.test(input);
  let markdown;
  if (isPdf && ocr) {
    // Image-only PDF: Tesseract's reading of each page. Every draft must be proofread.
    markdown = (await ocrPdf(input, { pages })).text;
  } else if (isPdf) {
    const r = await extractPdf(input, { pages, columns });
    if (r.chars < 50) throw new Error(`${input}: almost no text found (${r.chars} characters). Is it a scanned image? Try --ocr (needs Tesseract).`);
    markdown = r.markdown;
  } else {
    markdown = fs.readFileSync(input, "utf8");
  }
  // Emphasis in a PDF is a font guess (bold and italic look the same), so by default
  // it is used to find items and then dropped from the text.
  const strip = isPdf && !keepEmphasis;
  const tidy = (s) => (strip ? plain(s) : s);
  const drafts = [];
  if (format === "glowburn-and-radscars") {
    const r = parseGlowburn(markdown);
    for (const b of r.backgrounds) drafts.push({ kind: "glowburn-and-radscars", record: b.record, todos: b.todos });
    for (const t of r.tables) drafts.push({ kind: "table", record: t.record, todos: t.todos });
  } else if (format === "liminal-horror") {
    const r = parseLiminalHorror(markdown);
    for (const b of r.backgrounds) drafts.push({ kind: "liminal-horror", record: b, todos: [] });
    for (const t of r.tables) drafts.push({ kind: "table", record: t, todos: [] });
    if (drafts[0]) drafts[0].todos.push(...r.todos);
  } else if (format === "barebones") {
    const r = parseBarebones(markdown);
    for (const b of r.backgrounds) drafts.push({ kind: "barebones", record: b, todos: [] });
    for (const t of r.tables) drafts.push({ kind: "table", record: t, todos: [] });
    if (drafts[0]) drafts[0].todos.push(...r.todos);
  } else {
    const body = markdown.replace(/^﻿?---[\s\S]*?\n---\r?\n/, "");
    const chunks = body.split(/^(?=# )/m).filter((c) => /^# /.test(c));
    for (const chunk of chunks.length ? chunks : [body]) {
      const { record, todos } = parse2e(chunk);
      record.description = tidy(record.description);
      for (const t of record.tables) {
        t.question = tidy(t.question);
        for (const o of t.options) o.description = tidy(o.description);
      }
      drafts.push({ kind: "2e", record: { id: slugify(record.name), ...record }, todos });
    }
  }
  return { markdown, drafts };
}

