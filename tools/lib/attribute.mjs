// The complete per-record licence and attribution block, and stable key order.
// Pure functions with no Node imports: the CLI tools and the website's submission form
// share this file, so a record made in the browser carries exactly the credit the
// validator expects.
import { KINDS } from "./kinds.mjs";

/** Licences the database accepts, by SPDX id. */
export const LICENSES = {
  "CC-BY-SA-4.0": { label: "CC BY-SA 4.0", name: "Creative Commons Attribution-ShareAlike 4.0 International", url: "https://creativecommons.org/licenses/by-sa/4.0/" },
  "CC-BY-4.0": { label: "CC BY 4.0", name: "Creative Commons Attribution 4.0 International", url: "https://creativecommons.org/licenses/by/4.0/" },
};

export const licenseLabel = (license) => LICENSES[license?.id]?.label ?? String(license?.id);

/** Added to `attribution.changes` when a record has keywords: they are ours, not the author's. */
export const KEYWORDS_NOTE = "Keywords are editorial additions by the database maintainers, not part of the source.";

/**
 * Add `license` and `attribution` from the source publication.
 * @param {object} record  must have name
 * @param {object} source  a sources/*.yml document
 * @param {object} opts    sourceUrl (where this record's text is published), changes (extra note), transcribedBy
 */
export function attribute(record, source, { sourceUrl, changes, transcribedBy } = {}) {
  const url = sourceUrl ?? source.url;
  const allChanges = [source.changes, changes].filter(Boolean).join(" ");
  const attribution = {
    title: record.name,
    work: source.title,
    authors: [...source.authors],
    copyright: source.copyright,
    sourceUrl: url,
    support: source.support.map((s) => ({ ...s })),
    changes: allChanges,
    ...(transcribedBy?.length ? { transcribedBy } : {}),
    text: `"${record.name}" from ${source.title} by ${joinNames(source.authors)} (${url}), licensed ${licenseLabel(source.license)} (${source.license.url}). Adapted into structured data.`,
  };
  return withKeywordsNote({ ...record, source: source.id, license: { ...source.license }, attribution });
}

/** Add or remove KEYWORDS_NOTE so `changes` says whether the record carries keywords. */
export function withKeywordsNote(record) {
  const a = record.attribution;
  if (!a || typeof a.changes !== "string") return record;
  const base = a.changes.replace(` ${KEYWORDS_NOTE}`, "").replace(KEYWORDS_NOTE, "").trim();
  const changes = record.keywords?.length ? `${base} ${KEYWORDS_NOTE}`.trim() : base;
  return changes === a.changes ? record : { ...record, attribution: { ...a, changes } };
}

export const joinNames = (a) => (a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);

const pick = (obj, keys) => {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  for (const k of Object.keys(obj)) if (!(k in out)) out[k] = obj[k]; // keep unknowns visible to the validator
  return out;
};

export function ordered(kind, record) {
  return pick(record, KINDS[kind]?.order ?? []);
}
