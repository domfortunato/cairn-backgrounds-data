#!/usr/bin/env node
/**
 * Apply a reviewed keyword proposal: write its vocabulary to keywords.yml and its
 * keywords into each listed record (sorted, with the editorial note added to
 * attribution.changes). Records not listed are left alone. No source text is touched.
 *
 *   node tools/apply-keywords.mjs drafts/keywords-proposal.yml           show what would change
 *   node tools/apply-keywords.mjs drafts/keywords-proposal.yml --write   apply it
 *   ... --root <dir>                                                     another checkout (tests)
 *
 * Proposal format: { groups, keywords, records: { <kind>: { <id>: [keyword, ...] } } }.
 * An empty list removes a record's keywords.
 */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { ROOT, loadRepo, getAjv } from "./lib/repo.mjs";
import { toYaml, withKeywordsNote } from "./lib/records.mjs";
import { isBackgroundKind } from "./lib/kinds.mjs";

const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--root");
const write = args.includes("--write");
const root = args.includes("--root") ? path.resolve(args[args.indexOf("--root") + 1]) : ROOT;
if (!file) {
  console.error("usage: node tools/apply-keywords.mjs <proposal.yml> [--write]");
  process.exit(2);
}
const proposal = YAML.parse(fs.readFileSync(path.resolve(file), "utf8"));
const problems = [];

// The vocabulary must be valid on its own before anything is written.
const vocabulary = { groups: proposal.groups ?? [], keywords: proposal.keywords ?? [] };
const validate = getAjv().getSchema("keywords.schema.json");
if (!validate(vocabulary)) for (const e of validate.errors) problems.push(`vocabulary: ${e.instancePath} ${e.message}`);
const groups = new Set(vocabulary.groups.map((g) => g.id));
const known = new Set();
for (const k of vocabulary.keywords) {
  if (known.has(k.id)) problems.push(`vocabulary: duplicate keyword "${k.id}"`);
  if (!groups.has(k.group)) problems.push(`vocabulary: "${k.id}" is in unknown group "${k.group}"`);
  known.add(k.id);
}

// Every listed record must exist, and use only known keywords.
const repo = loadRepo(root);
const byKey = new Map(repo.records.filter((r) => r.data && r.kind !== "table").map((r) => [`${r.kind}/${r.data.id}`, r]));
const changes = [];
for (const [kind, list] of Object.entries(proposal.records ?? {})) {
  if (!isBackgroundKind(kind)) { problems.push(`records: unknown kind "${kind}"`); continue; }
  for (const [id, kws] of Object.entries(list ?? {})) {
    const r = byKey.get(`${kind}/${id}`);
    if (!r) { problems.push(`records: no ${kind} background "${id}"`); continue; }
    const keywords = [...new Set(kws ?? [])].sort();
    for (const k of keywords) if (!known.has(k)) problems.push(`records: ${kind}/${id} uses unknown keyword "${k}"`);
    const { keywords: _old, ...rest } = r.data;
    const next = withKeywordsNote(keywords.length ? { ...rest, keywords } : rest);
    const before = fs.readFileSync(r.file, "utf8").replace(/\r\n/g, "\n");
    const after = toYaml(kind, next);
    if (before !== after) changes.push({ r, kind, after, keywords });
  }
}

if (problems.length) {
  console.error(`${problems.length} problem(s); nothing written:`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}

const vocabYaml = [
  "# The controlled vocabulary of editorial keywords (schema/keywords.schema.json).",
  "#",
  "# Keywords help people find backgrounds. They are chosen by the database maintainers and",
  "# are NOT part of any source text; records that carry them say so in attribution.changes.",
  "# Add a keyword by pull request, with a one-line description of when to use it.",
  YAML.stringify(vocabulary, { lineWidth: 0 }),
].join("\n");
const kwFile = path.join(root, "keywords.yml");
const vocabChanged = !fs.existsSync(kwFile) || fs.readFileSync(kwFile, "utf8").replace(/\r\n/g, "\n") !== vocabYaml;

const used = new Map();
for (const c of changes) for (const k of c.keywords) used.set(k, (used.get(k) ?? 0) + 1);
console.log(`${vocabulary.keywords.length} keywords in ${groups.size} groups${vocabChanged ? " (keywords.yml changes)" : ""}; ${changes.length} record(s) change.`);
for (const k of vocabulary.keywords) console.log(`  ${String(used.get(k.id) ?? 0).padStart(3)}  ${k.id}`);

if (!write) {
  console.log("\nDry run. Add --write to apply, then run npm run validate && npm run build.");
  process.exit(0);
}
if (vocabChanged) fs.writeFileSync(kwFile, vocabYaml);
for (const c of changes) fs.writeFileSync(c.r.file, c.after);
console.log(`\nWrote ${vocabChanged ? "keywords.yml and " : ""}${changes.length} record(s). Next: npm run validate && npm run build.`);
