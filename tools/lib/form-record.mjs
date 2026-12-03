// The website's submission form, as pure functions: form state <-> record.
// No DOM and no Node imports, so the tests run it in Node and the site runs it in the
// browser. Items are typed (pasted) one per line as printed, e.g. "Taser (d6, non-lethal)",
// and parsed by the same parseItemText the importers use.
import { BACKGROUND_KINDS, FACES } from "./kinds.mjs";
import { attribute } from "./attribute.mjs";
import { parseItemText, slugify } from "./text.mjs";

/**
 * Fields the form shows for each kind, after the common ones (source, name, id).
 * type: text | textarea | number | select | lines (one entry per line) | items (one
 * printed item per line) | tables (2e question tables). `when` limits a field to some
 * values of `type` (Liminal Horror and Glowburn records come in more than one shape).
 */
export const FORM_FIELDS = {
  "2e": [
    { key: "description", label: "Description", type: "textarea", required: true },
    { key: "names", label: "Names (one per line)", type: "lines", required: true },
    { key: "startingGold", label: "Starting gold", type: "text", placeholder: "3d6", required: true },
    { key: "startingGear", label: "Starting gear (one item per line, as printed)", type: "items", required: true },
    { key: "extraBonds", label: "Extra rolls on the Bonds table", type: "number" },
    { key: "tables", label: "Question tables", type: "tables" },
  ],
  barebones: [
    { key: "roll", label: "d100 roll", type: "number", required: true, min: 1, max: 100 },
    { key: "items", label: "Items (one per line, as printed)", type: "items", required: true },
  ],
  "liminal-horror": [
    { key: "type", label: "List", type: "select", options: ["background", "archetype", "funnel"], required: true },
    { key: "roll", label: "Number in its list", type: "number", min: 1 },
    { key: "description", label: "Archetype paragraph", type: "textarea", when: ["archetype"], required: true },
    { key: "items", label: "Items (one per line, as printed)", type: "items", required: true },
    { key: "grants", label: "Non-item grants from the Take: line (one per line, e.g. two Rituals)", type: "lines", when: ["archetype"] },
  ],
  "glowburn-and-radscars": [
    { key: "type", label: "Kind", type: "select", options: ["birth-augur", "archetype"], required: true },
    { key: "hp", label: "HP value", type: "number", min: 1, max: 6, when: ["birth-augur"], required: true },
    { key: "roll", label: "1d4 roll", type: "number", min: 1, max: 4, when: ["birth-augur"], required: true },
    { key: "description", label: "Tagline", type: "textarea", when: ["archetype"], required: true },
    { key: "items", label: "Starting items (one per line, as printed)", type: "items", required: true },
    { key: "abilities", label: "Starting abilities (one per line)", type: "lines", when: ["archetype"] },
    { key: "abilityInstruction", label: "Additional ability: instruction", type: "text", when: ["archetype"] },
    { key: "abilityOptions", label: "Additional ability options (one per line: Name - text)", type: "lines", when: ["archetype"] },
    { key: "appearanceTable", label: "Appearance table id", type: "text", when: ["archetype"] },
  ],
};

/** Fields shown for this kind and state. */
export const fieldsFor = (kind, state = {}) =>
  (FORM_FIELDS[kind] ?? []).filter((f) => !f.when || f.when.includes(state.type));

const lines = (s) => String(s ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
const num = (v) => (v === "" || v === undefined || v === null ? undefined : Number(v));

/** Parse printed item lines into items and containers. */
export function parseItems(text, problems, label, { containers = true } = {}) {
  const items = [];
  const boxes = [];
  for (const line of lines(text)) {
    const { item, container } = parseItemText(line);
    if (container && containers) boxes.push(container);
    else if (container) { items.push({ name: line }); problems.push(`${label}: "${line}" reads as a container, which this kind does not have; kept as a plain item`); }
    else items.push(item);
  }
  return { items, containers: boxes };
}

/**
 * A 2e question table's options, typed as blocks separated by blank lines. In a block,
 * lines starting "item:" are the items the option grants, "bonus gold:" its extra coin,
 * and every other line is the option's text.
 */
function parseOptions(text, problems, label) {
  return String(text ?? "").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((block) => {
    const desc = [];
    const itemLines = [];
    let bonusGold;
    for (const l of block.split("\n").map((x) => x.trim()).filter(Boolean)) {
      const it = l.match(/^item:\s*(.+)$/i);
      const g = l.match(/^bonus gold:\s*(\d+)$/i);
      if (it) itemLines.push(it[1]);
      else if (g) bonusGold = Number(g[1]);
      else desc.push(l);
    }
    const { items, containers } = parseItems(itemLines.join("\n"), problems, label);
    return {
      description: desc.join(" "),
      ...(bonusGold !== undefined ? { bonusGold } : {}),
      ...(items.length ? { items } : {}),
      ...(containers.length ? { containers } : {}),
    };
  });
}

/**
 * Form state -> a complete record (with licence and attribution from the source).
 * @returns {{ record: object, path: string, problems: string[] }}
 */
export function buildRecord(kind, state, source) {
  const problems = [];
  const name = String(state.name ?? "").trim();
  if (!name) problems.push("Name is required.");
  const id = String(state.id ?? "").trim() || slugify(name);
  const r = { id, name, source: source?.id };

  for (const f of fieldsFor(kind, state)) {
    const v = state[f.key];
    const empty = v === undefined || v === null || String(v).trim() === "" || (Array.isArray(v) && !v.length);
    if (f.required && empty) problems.push(`${f.label} is required.`);
    if (empty) continue;
    if (f.type === "text" || f.type === "textarea" || f.type === "select") r[f.key] = String(v).trim().replace(/\s*\n\s*/g, " ");
    else if (f.type === "number") r[f.key] = num(v);
    else if (f.type === "lines") r[f.key] = lines(v);
    else if (f.type === "items") {
      const { items, containers } = parseItems(v, problems, f.label, { containers: kind !== "liminal-horror" });
      if (items.length) r[f.key] = items;
      if (containers.length) r.containers = [...(r.containers ?? []), ...containers];
    } else if (f.type === "tables") {
      r.tables = (v ?? []).filter((t) => t.question?.trim()).map((t, i) => {
        const options = parseOptions(t.options, problems, `table ${i + 1}`);
        const faces = FACES[t.die];
        if (faces && options.length !== faces) problems.push(`Table ${i + 1} ("${t.question}") is a ${t.die} but has ${options.length} options; it needs ${faces}.`);
        return { question: t.question.trim(), die: t.die, options };
      });
    }
  }
  if (kind === "2e" && !r.tables?.length) problems.push("At least one question table, with its question, is required.");
  if (kind === "glowburn-and-radscars" && r.type === "archetype") {
    const options = (r.abilityOptions ?? []).map((l) => {
      const m = l.match(/^(.+?)\s+[-–—]\s+(.+)$/);
      if (!m) problems.push(`Ability option "${l}" needs the form "Name - text".`);
      return m ? { name: m[1].trim(), text: m[2].trim() } : { name: l, text: l };
    });
    if (r.abilityInstruction && options.length) r.abilityChoice = { instruction: r.abilityInstruction, options };
    else if (r.abilityInstruction || options.length) problems.push("An additional ability needs both its instruction and at least one option.");
  }
  delete r.abilityInstruction;
  delete r.abilityOptions;

  const keywords = [...new Set(state.keywords ?? [])].sort();
  if (keywords.length) r.keywords = keywords;
  if (!source) return { record: r, path: "", problems: [...problems, "Choose a source."] };
  const transcribedBy = lines(state.transcribedBy);
  const record = attribute(r, source, {
    ...(String(state.sourceUrl ?? "").trim() ? { sourceUrl: state.sourceUrl.trim() } : {}),
    ...(transcribedBy.length ? { transcribedBy } : {}),
  });
  return { record, path: `backgrounds/${kind}/${source.id}/${id}.yml`, problems };
}

// --- record -> form state (to correct an existing record in the form) ---------------

/** Print an item the way the form expects to read it back. */
export function formatItem(item) {
  const stats = [];
  if (item.damage) stats.push(item.damage);
  if (item.armor !== undefined) stats.push(`${item.armor} Armor`);
  if (item.stability !== undefined) stats.push(`+${item.stability} Stability`);
  if (item.bulky) stats.push("bulky");
  if (item.petty) stats.push("petty");
  if (item.blast) stats.push("blast");
  if (item.uses !== undefined) stats.push(`${item.uses} ${item.uses === 1 ? "use" : "uses"}`);
  if (item.charges !== undefined) stats.push(`${item.charges} ${item.charges === 1 ? "charge" : "charges"}`);
  stats.push(...(item.tags ?? []));
  if (item.description && item.spell) return `${item.name.replace(/\s*\(.*\)$/, "")} (${item.spell}: ${item.description})`;
  return stats.length ? `${item.name} (${stats.join(", ")})` : item.name;
}

export const formatContainer = (c) => `${c.name} (+${c.slots} slots${c.description ? `, ${c.description}` : ""})`;

/** An existing record as form state. Fields the form cannot express are listed in `lossy`. */
export function recordToState(kind, rec) {
  const lossy = [];
  // An item survives only if reading its printed form back gives the same fields.
  const check = (x, isContainer) => {
    const text = isContainer ? formatContainer(x) : formatItem(x);
    const back = parseItemText(text);
    if (JSON.stringify(isContainer ? back.container : back.item) !== JSON.stringify(x)) lossy.push(`"${x.name}" would change when read back from "${text}"`);
    return text;
  };
  const itemText = (items = [], containers = []) => [...items.map((i) => check(i, false)), ...containers.map((c) => check(c, true))].join("\n");
  const s = {
    name: rec.name, id: rec.id, source: rec.source, keywords: [...(rec.keywords ?? [])],
    transcribedBy: (rec.attribution?.transcribedBy ?? []).join("\n"),
  };
  for (const f of fieldsFor(kind, rec)) {
    const v = rec[f.key];
    if (f.type === "items") s[f.key] = itemText(v, f.key === "items" || f.key === "startingGear" ? rec.containers : []);
    else if (f.type === "lines") s[f.key] = (v ?? []).join("\n");
    else if (f.type === "tables") {
      s.tables = (v ?? []).map((t) => ({
        question: t.question, die: t.die,
        options: t.options.map((o) => [
          o.description,
          ...(o.bonusGold !== undefined ? [`bonus gold: ${o.bonusGold}`] : []),
          ...(o.items ?? []).map((i) => `item: ${check(i, false)}`),
          ...(o.containers ?? []).map((c) => `item: ${check(c, true)}`),
        ].join("\n")).join("\n\n"),
      }));
      for (const t of v ?? []) for (const o of t.options) if (o.gearBudget !== undefined) lossy.push(`"${o.description.slice(0, 30)}…": gearBudget`);
    } else if (v !== undefined) s[f.key] = String(v);
  }
  if (kind === "glowburn-and-radscars" && rec.abilityChoice) {
    s.abilityInstruction = rec.abilityChoice.instruction;
    s.abilityOptions = rec.abilityChoice.options.map((o) => `${o.name} - ${o.text}`).join("\n");
  }
  if (rec.attribution?.sourceUrl) s.sourceUrl = rec.attribution.sourceUrl;
  return { state: s, lossy };
}

export const kindOfSource = (source) => (source && BACKGROUND_KINDS[source.kind] ? source.kind : null);
