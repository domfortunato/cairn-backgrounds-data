import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import YAML from "yaml";
import { ROOT } from "../tools/lib/repo.mjs";
import { withKeywordsNote } from "../tools/lib/attribute.mjs";

/** Copy the real data (sources, keywords, backgrounds, tables) into a fresh temp repo. */
export function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cbd-test-"));
  for (const d of ["sources", "backgrounds", "tables"]) {
    fs.cpSync(path.join(ROOT, d), path.join(dir, d), { recursive: true });
  }
  fs.copyFileSync(path.join(ROOT, "keywords.yml"), path.join(dir, "keywords.yml"));
  return dir;
}

export const readY = (root, rel) => YAML.parse(fs.readFileSync(path.join(root, rel), "utf8"));
export const writeY = (root, rel, data) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), YAML.stringify(data));
};
/** Read, change and write back one record. */
export function mutate(root, rel, fn) {
  const d = readY(root, rel);
  fn(d);
  writeY(root, rel, d);
}
export const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true });

/** Remove every record's keywords (and the editorial note), for tests with their own vocabulary. */
export function untag(root) {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".yml") ? [path.join(d, e.name)] : []);
  for (const f of walk(path.join(root, "backgrounds"))) {
    const rel = path.relative(root, f);
    const d = readY(root, rel);
    if (!d.keywords) continue;
    delete d.keywords;
    writeY(root, rel, withKeywordsNote(d));
  }
}
