#!/usr/bin/env node
/**
 * Import backgrounds from a PDF or a markdown file into drafts/ for review.
 *
 *   npm run import -- <file.pdf|file.md> --source <id> [--format <kind>]
 *                     [--pages 4-12] [--columns 2] [--keep-emphasis] [--ocr]
 *
 * --ocr reads an image-only PDF with Tesseract (tools/import/ocr.mjs) instead of its text
 * layer. OCR makes mistakes: every OCR draft carries a TODO to proofread it against its page.
 *
 * 1. EXTRACT  a PDF to Cairn-layout markdown (tools/import/pdf.mjs), saved as
 *             drafts/<source>/_extracted.md so a reviewer can read what the tools saw.
 * 2. PARSE    each "# Name" section (2e) or the d100 table (barebones).
 * 3. WRITE    drafts/<source>/<slug>.yml, each with its full licence and attribution
 *             from sources/<source>.yml, and its open questions as # TODO comments.
 * 4. CHECK    every prose string against _extracted.md (tools/check-verbatim.mjs).
 *
 * Nothing here writes or rewrites wording; it only moves the published words into
 * fields. A human reviews each draft, fixes the TODOs, and moves it into backgrounds/.
 * The source must exist in sources/ first, with a CC BY-SA 4.0 or CC BY 4.0 licence.
 */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { ROOT, validateRepo } from "../lib/repo.mjs";
import { attribute, toYaml } from "../lib/records.mjs";
import { importFile } from "./extract.mjs";
import { check } from "../check-verbatim.mjs";

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
const sourceId = opt("--source");
if (!file || !sourceId) {
  console.error("usage: npm run import -- <file.pdf|file.md> --source <id> [--format <kind>] [--pages 4-12] [--columns 2] [--keep-emphasis] [--ocr]");
  process.exit(2);
}
const sourceFile = path.join(ROOT, "sources", `${sourceId}.yml`);
if (!fs.existsSync(sourceFile)) {
  console.error(`No sources/${sourceId}.yml. Add the publication there first (see CONTRIBUTING.md), with its CC BY-SA 4.0 or CC BY 4.0 licence.`);
  process.exit(2);
}
const source = YAML.parse(fs.readFileSync(sourceFile, "utf8"));
// The source's kind decides the layout to parse; --format overrides it.
const format = opt("--format") ?? source.kind ?? "2e";
const outDir = path.join(ROOT, "drafts", sourceId);
fs.mkdirSync(outDir, { recursive: true });

const range = opt("--pages")?.split("-").map(Number);
const { markdown, drafts } = await importFile(path.resolve(file), {
  format,
  pages: range ? [range[0], range[1] ?? range[0]] : undefined,
  columns: Number(opt("--columns") ?? 1),
  keepEmphasis: args.includes("--keep-emphasis"),
  ocr: args.includes("--ocr"),
});
fs.writeFileSync(path.join(outDir, "_extracted.md"), markdown);

const written = [];
for (const d of drafts) {
  const rec = attribute(d.record, source, {});
  const header = [
    `DRAFT imported from ${path.basename(file)} by tools/import/import.mjs.`,
    "Review against the source, fix every TODO, then move this file to",
    d.kind === "table" ? `tables/${source.kind}/${sourceId}/.` : `backgrounds/${d.kind}/${sourceId}/.`,
    ...d.todos.map((t) => `TODO: ${t}`),
  ].join("\n");
  const out = path.join(outDir, `${rec.id}.yml`);
  fs.writeFileSync(out, toYaml(d.kind, rec, { header }));
  written.push({ file: path.relative(ROOT, out).split(path.sep).join("/"), data: rec, todos: d.todos.length });
}

console.log(`Extracted ${path.basename(file)} -> drafts/${sourceId}/_extracted.md`);
for (const w of written) console.log(`  ${w.file}${w.todos ? `  (${w.todos} TODO)` : ""}`);

const v = check(written, markdown);
if (v.errors.length) {
  console.log(`\nVerbatim check: ${v.errors.length} string(s) not found in the extracted text:`);
  for (const e of v.errors) console.log(`  ${e}`);
} else console.log("\nVerbatim check: all prose found in the extracted text.");

const schemaProblems = validateRepo().errors.filter((e) => e.file.startsWith(`drafts/${sourceId}/`));
if (schemaProblems.length) {
  console.log(`\nSchema: ${schemaProblems.length} problem(s) to fix before moving the drafts:`);
  for (const e of schemaProblems) console.log(`  ${e.file}: ${e.message}`);
} else console.log("Schema: drafts are valid.");
