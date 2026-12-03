#!/usr/bin/env node
/**
 * Check that every piece of prose in the database appears, word for word, in the
 * published source. Comparison ignores formatting (bold, italic, links), case,
 * whitespace and quote/dash styles, nothing else.
 *
 *   node tools/check-verbatim.mjs                      built-in upstream checks (Cairn 2e, Barebones)
 *        [--upstream <dir>]                            read yochaigal/cairn files from a local copy
 *   node tools/check-verbatim.mjs --records <dir> --against <file>
 *                                                      every .yml in <dir> against one text/markdown file
 *                                                      (e.g. drafts/<source>/ against its _extracted.md)
 *
 * Prose (descriptions, questions, option text, names, table text) that is missing is an
 * ERROR. Item and container names are labels and are only WARNED about, since a label may
 * be normalised ("Scroll (Mirrorwalk)" for "a Scroll of Mirrorwalk").
 */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { ROOT } from "./lib/repo.mjs";
import { normalise } from "./lib/text.mjs";

const RAW = "https://raw.githubusercontent.com/yochaigal/cairn/main";
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };

/** Collapse markdown tables, bullets and headings to plain running text. */
export function haystack(text) {
  return normalise(
    String(text)
      .replace(/^---[\s\S]*?\n---\n/, "")
      .replace(/^\s*\|?\s*:?-{2,}.*$/gm, " ")
      .replace(/\|/g, " ")
      .replace(/^\s*(#+|>|[-*])\s+/gm, " ")
      .replace(/\n/g, " "),
  );
}

/** Prose and labels of one record. */
export function strings(rec) {
  const prose = [];
  const labels = [];
  const item = (i) => { labels.push(i.name); if (i.description) prose.push(i.description); };
  if (rec.name) labels.push(rec.name);
  if (rec.description) prose.push(rec.description); // a background's, or a table's printed note
  for (const n of rec.names ?? []) prose.push(n);
  for (const g of rec.grants ?? []) prose.push(g);
  for (const a of rec.abilities ?? []) prose.push(a);
  if (rec.abilityChoice) {
    prose.push(rec.abilityChoice.instruction);
    for (const o of rec.abilityChoice.options) { labels.push(o.name); prose.push(o.text); }
  }
  for (const i of [...(rec.startingGear ?? []), ...(rec.items ?? [])]) item(i);
  for (const c of rec.containers ?? []) labels.push(c.name);
  for (const t of rec.tables ?? []) {
    prose.push(t.question);
    for (const o of t.options ?? []) {
      prose.push(o.description);
      for (const i of o.items ?? []) item(i);
      for (const c of o.containers ?? []) labels.push(c.name);
    }
  }
  for (const r of rec.results ?? []) {
    if (r.text) prose.push(r.text);
    if (r.item) item(r.item);
    if (r.container) labels.push(r.container.name);
  }
  return { prose, labels };
}

/** A prose string is found if each of its colon-separated parts is (tables join "Item: text"). */
function found(hay, s) {
  const parts = normalise(s).split(/:\s+/).map((p) => p.trim()).filter((p) => p.length > 2);
  return parts.every((p) => hay.includes(p));
}

export function check(records, refText) {
  const hay = haystack(refText);
  const errors = [];
  const warnings = [];
  for (const { file, data } of records) {
    const { prose, labels } = strings(data);
    for (const s of prose) if (!found(hay, s)) errors.push(`${file}: not in source: "${s.slice(0, 120)}${s.length > 120 ? "…" : ""}"`);
    for (const s of labels) {
      const bare = normalise(s).replace(/\s*\(.*\)$/, "");
      if (!hay.includes(bare)) warnings.push(`${file}: label "${s}" is not printed as such`);
    }
  }
  return { errors, warnings };
}

const readRecords = (dir) =>
  fs.readdirSync(dir).filter((f) => f.endsWith(".yml") && !f.startsWith("_")).sort()
    .map((f) => ({ file: path.relative(ROOT, path.join(dir, f)).split(path.sep).join("/"), data: YAML.parse(fs.readFileSync(path.join(dir, f), "utf8")) }));

async function upstream(rel) {
  const dir = opt("--upstream");
  if (dir) return fs.readFileSync(path.join(dir, rel), "utf8");
  const res = await fetch(`${RAW}/${rel}`);
  if (!res.ok) throw new Error(`fetch ${rel}: HTTP ${res.status}`);
  return res.text();
}

async function main() {
  let errors = [];
  let warnings = [];
  const add = (r) => { errors.push(...r.errors); warnings.push(...r.warnings); };

  if (opt("--records")) {
    const ref = fs.readFileSync(path.resolve(opt("--against")), "utf8");
    add(check(readRecords(path.resolve(opt("--records"))), ref));
  } else {
    for (const rec of readRecords(path.join(ROOT, "backgrounds/2e/cairn-2e"))) {
      add(check([rec], await upstream(`second-edition/backgrounds/${rec.data.id}.md`)));
    }
    const bb = await upstream("barebones/rules/barebones-character-creation.md");
    add(check(readRecords(path.join(ROOT, "backgrounds/barebones/cairn-barebones")), bb));
    add(check(readRecords(path.join(ROOT, "tables/barebones/cairn-barebones")), bb));
    console.log("Checked Cairn 2e and Barebones against yochaigal/cairn. (Backgrounds for Cairn has no text upstream: check it against its PDF with --records/--against.)");
  }

  if (warnings.length && !args.includes("--quiet")) {
    console.log(`\n${warnings.length} label warning(s):`);
    for (const w of warnings) console.log(`  ${w}`);
  }
  if (errors.length) {
    console.error(`\n${errors.length} prose string(s) not found in the source:`);
    for (const e of errors) console.error(`  ${e}`);
    process.exit(1);
  }
  console.log("\nOK: all prose found verbatim.");
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/").replace(/^\//, "")}`) main();
