// Write records as YAML in stable key order.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

import { formatRecord } from "./yaml-format.mjs";

// The credit logic and key order live in attribute.mjs, which has no Node imports so the
// website can use it too. Re-exported here for the importers, seed script and tests.
export { attribute, ordered, withKeywordsNote, LICENSES, licenseLabel, KEYWORDS_NOTE } from "./attribute.mjs";

export function toYaml(kind, record, opts) {
  return formatRecord(YAML, kind, record, opts);
}

export function writeRecord(file, kind, record, opts) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, toYaml(kind, record, opts));
}
