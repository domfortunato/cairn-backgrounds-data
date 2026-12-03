// Record -> YAML text, in stable key order. Pure: the yaml library is passed in, so the CLI
// tools (Node's yaml) and the website's submission form (yaml's browser build) produce
// byte-identical files.
import { ordered } from "./attribute.mjs";

export function formatRecord(YAML, kind, record, { header } = {}) {
  const doc = new YAML.Document(ordered(kind, record));
  // Table ranges read best inline: range: [1, 6]
  YAML.visit(doc, { Pair(_, pair) { if (pair.key?.value === "range" && YAML.isSeq(pair.value)) pair.value.flow = true; } });
  const body = doc.toString({ lineWidth: 100, minContentWidth: 40 });
  return (header ? header.split("\n").map((l) => `# ${l}`).join("\n") + "\n" : "") + body;
}
