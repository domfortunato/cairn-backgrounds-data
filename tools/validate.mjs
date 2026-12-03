#!/usr/bin/env node
// Validate every source, background, table and draft. Exit 1 on any error.
//   node tools/validate.mjs [repo-root]
import path from "node:path";
import { validateRepo, ROOT } from "./lib/repo.mjs";
import { KINDS } from "./lib/kinds.mjs";

const root = process.argv[2] ? path.resolve(process.argv[2]) : ROOT;
const { errors, counts, repo } = validateRepo(root);

for (const [key, n] of Object.entries(counts).sort()) {
  const [kind, src] = key.split(":");
  console.log(`  ${String(n).padStart(4)}  ${kind === "table" ? "tables" : `${KINDS[kind]?.label ?? kind} backgrounds`} from ${src}`);
}
if (repo.drafts.length) console.log(`  ${String(repo.drafts.length).padStart(4)}  drafts (schema-checked only, not built)`);

if (errors.length) {
  console.error(`\n${errors.length} error(s):`);
  for (const e of errors) console.error(`  ${e.file}: ${e.message}`);
  process.exit(1);
}
console.log(`\nOK: ${repo.sources.length} sources, ${repo.records.length} records.`);
