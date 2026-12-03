// The submission form: builds a record in the browser with the same code as the CLI tools
// (credit from the source, stable key order), then hands it to GitHub, which forks the
// repository and opens a pull request. CI and a maintainer's review are the gate.
import { GITHUB, BRANCH } from "./config.js";
import { BACKGROUND_KINDS } from "./lib/kinds.mjs";
import { fieldsFor, buildRecord, recordToState } from "./lib/form-record.mjs";
import { formatRecord } from "./lib/yaml-format.mjs";
import { esc } from "./lib/render.mjs";
import * as YAML from "./vendor/yaml/index.js";

const MAX_URL = 7000; // GitHub rejects much longer URLs; past this, paste instead
const SAVE = "cbd-form";

document.getElementById("repo-link").href = GITHUB;
document.getElementById("new-source").href = `${GITHUB}/issues/new?template=new-source.yml`;

const data = await (await fetch("data/bundle-all.json")).json();
const sources = Object.fromEntries(Object.entries(data.sources).filter(([, s]) => BACKGROUND_KINDS[s.kind]));
const vocab = data.keywords ?? { groups: [], keywords: [] };
const existing = new Map(); // kind -> Map(id -> source)
for (const [kind, list] of Object.entries(data.backgrounds)) existing.set(kind, new Map(list.map((r) => [r.id, r.source])));

const form = document.getElementById("form");
const preview = document.getElementById("preview");
const problemsEl = document.getElementById("problems");
const status = document.getElementById("status");

// --- state: a new entry, an autosaved draft, or an existing record to correct ---------
let editing = null; // "kind/source/id" when correcting
let state = JSON.parse(localStorage.getItem(SAVE) ?? "null") ?? { source: "", keywords: [], tables: [] };
const editKey = new URLSearchParams(location.hash.slice(1)).get("edit");
if (editKey) {
  const [kind, source, id] = editKey.split("/");
  const rec = data.backgrounds[kind]?.find((r) => r.id === id && r.source === source);
  if (rec) {
    const { state: s, lossy } = recordToState(kind, rec);
    state = s;
    editing = editKey;
    document.getElementById("edit-note").innerHTML = `<div class="notice" style="margin-top:12px"><p>Correcting <strong>${esc(rec.name)}</strong>. Change only what differs from the source.</p>${lossy.length ? `<p><strong>Careful:</strong> the form cannot hold everything in this record, so submitting it would change: ${lossy.map(esc).join("; ")}. Use <a href="${esc(`${GITHUB}/edit/${BRANCH}/backgrounds/${kind}/${source}/${id}.yml`)}">Edit on GitHub</a> instead.</p>` : ""}</div>`;
  }
}
const kindOf = () => sources[state.source]?.kind ?? null;
const save = () => { if (!editing) localStorage.setItem(SAVE, JSON.stringify(state)); };

// --- rendering the form -------------------------------------------------------------
const field = (f, value) => {
  const id = `f-${f.key}`;
  const label = `<label for="${id}">${esc(f.label)}${f.required ? " *" : ""}</label>`;
  if (f.type === "textarea" || f.type === "lines" || f.type === "items") {
    return `<div class="field">${label}<textarea id="${id}" data-key="${f.key}" rows="${f.type === "textarea" ? 4 : 5}">${esc(value ?? "")}</textarea></div>`;
  }
  if (f.type === "select") {
    return `<div class="field">${label}<select id="${id}" data-key="${f.key}"><option value=""></option>${f.options.map((o) => `<option${o === value ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></div>`;
  }
  if (f.type === "tables") return tablesEditor();
  return `<div class="field">${label}<input id="${id}" data-key="${f.key}" type="${f.type === "number" ? "number" : "text"}"${f.min ? ` min="${f.min}"` : ""}${f.max ? ` max="${f.max}"` : ""}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ""} value="${esc(value ?? "")}"></div>`;
};

function tablesEditor() {
  const tables = state.tables?.length ? state.tables : [{ question: "", die: "d6", options: "" }, { question: "", die: "d6", options: "" }];
  state.tables = tables;
  return tables.map((t, i) => `<fieldset><legend>Question table ${i + 1}</legend>
    <div class="field"><label for="t${i}q">Question</label><input id="t${i}q" data-table="${i}" data-tkey="question" value="${esc(t.question)}"></div>
    <div class="field"><label for="t${i}d">Die</label><select id="t${i}d" data-table="${i}" data-tkey="die">${["d4", "d6", "d8", "d10", "d12", "d20"].map((d) => `<option${d === t.die ? " selected" : ""}>${d}</option>`).join("")}</select></div>
    <div class="field"><label for="t${i}o">Options, in roll order, separated by a blank line</label>
      <textarea id="t${i}o" data-table="${i}" data-tkey="options" rows="10">${esc(t.options)}</textarea>
      <div class="help">In an option, a line <code>item: Rope (25ft)</code> is an item it grants and <code>bonus gold: 20</code> extra coin; every other line is the option's text.</div></div>
    ${tables.length > 1 ? `<button type="button" data-remove-table="${i}">Remove this table</button>` : ""}
  </fieldset>`).join("") + `<button type="button" id="add-table">Add a table</button>`;
}

function renderForm() {
  const kind = kindOf();
  const groups = {};
  for (const [id, s] of Object.entries(sources)) (groups[BACKGROUND_KINDS[s.kind].label] ??= []).push([id, s]);
  form.innerHTML = `
    <div class="field"><label for="f-source">Source *</label><select id="f-source" data-key="source" ${editing ? "disabled" : ""}>
      <option value="">Choose the publication…</option>
      ${Object.entries(groups).map(([label, list]) => `<optgroup label="${esc(label)}">${list.map(([id, s]) => `<option value="${esc(id)}"${id === state.source ? " selected" : ""}>${esc(s.title)}</option>`).join("")}</optgroup>`).join("")}
    </select></div>
    ${kind ? `
      <div class="field"><label for="f-name">Name *</label><input id="f-name" data-key="name" value="${esc(state.name ?? "")}"></div>
      <div class="field"><label for="f-id">Id</label><input id="f-id" data-key="id" value="${esc(state.id ?? "")}" placeholder="made from the name" ${editing ? "disabled" : ""}>
        <div class="help">Lowercase words joined by hyphens; it becomes the file name.</div></div>
      ${fieldsFor(kind, state).map((f) => field(f, state[f.key])).join("")}
      <fieldset><legend>Keywords (editorial, optional)</legend>
        ${vocab.keywords.length ? vocab.keywords.map((k) => `<label style="display:inline-flex;gap:4px;margin:2px 10px 2px 0;font-weight:normal"><input type="checkbox" style="width:auto" data-keyword="${esc(k.id)}" ${state.keywords?.includes(k.id) ? "checked" : ""}> <span title="${esc(k.description)}">${esc(k.label)}</span></label>`).join("") : `<p class="meta">No keywords are defined yet.</p>`}
      </fieldset>
      <div class="field"><label for="f-sourceUrl">Where this text is published (if not the source's main page)</label><input id="f-sourceUrl" data-key="sourceUrl" value="${esc(state.sourceUrl ?? "")}" placeholder="${esc(sources[state.source].url)}"></div>
      <div class="field"><label for="f-transcribedBy">Transcribed by (optional, your name or handle)</label><input id="f-transcribedBy" data-key="transcribedBy" value="${esc(state.transcribedBy ?? "")}"></div>
    ` : ""}`;
  update();
}

// --- live preview -------------------------------------------------------------------
let current = null;
function update() {
  const kind = kindOf();
  if (!kind) { preview.textContent = "Choose a source to begin."; problemsEl.innerHTML = ""; current = null; return; }
  const { record, path, problems } = buildRecord(kind, state, sources[state.source]);
  const owner = existing.get(kind)?.get(record.id);
  if (owner && editing !== `${kind}/${owner}/${record.id}`) problems.push(`A ${BACKGROUND_KINDS[kind].label} background with the id "${record.id}" already exists (in ${owner}). Choose another id, or correct that record instead.`);
  current = { yaml: formatRecord(YAML, kind, record), path, problems };
  preview.textContent = current.yaml;
  problemsEl.innerHTML = problems.length ? `<ul>${problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : "";
}

form.addEventListener("input", (ev) => {
  const t = ev.target;
  if (t.dataset.key) state[t.dataset.key] = t.value;
  else if (t.dataset.table) state.tables[Number(t.dataset.table)][t.dataset.tkey] = t.value;
  else if (t.dataset.keyword) {
    const set = new Set(state.keywords ?? []);
    if (t.checked) set.add(t.dataset.keyword); else set.delete(t.dataset.keyword);
    state.keywords = [...set];
  }
  save();
  // The source and a record's type change which fields exist.
  if (t.dataset.key === "source" || t.dataset.key === "type") renderForm(); else update();
});
form.addEventListener("click", (ev) => {
  if (ev.target.id === "add-table") { state.tables.push({ question: "", die: "d6", options: "" }); save(); renderForm(); }
  if (ev.target.dataset.removeTable) { state.tables.splice(Number(ev.target.dataset.removeTable), 1); save(); renderForm(); }
});

// --- hand-off to GitHub -------------------------------------------------------------
async function copy() {
  await navigator.clipboard.writeText(current.yaml);
  status.textContent = "YAML copied to the clipboard.";
}
document.getElementById("copy").addEventListener("click", () => current && copy());
document.getElementById("reset").addEventListener("click", () => {
  if (!confirm("Clear the form?")) return;
  localStorage.removeItem(SAVE);
  location.hash = "";
  location.reload();
});
document.getElementById("open-pr").addEventListener("click", async () => {
  if (!current) return;
  if (current.problems.length && !confirm("The preview lists problems that will make the pull request fail its checks. Open it anyway?")) return;
  if (editing) {
    // GitHub's editor cannot be prefilled with new content for an existing file.
    await copy();
    status.textContent = "YAML copied. In the GitHub editor that opens, select all, paste, and propose the change.";
    window.open(`${GITHUB}/edit/${BRANCH}/${current.path}`, "_blank", "noopener");
    return;
  }
  const url = `${GITHUB}/new/${BRANCH}?filename=${encodeURIComponent(current.path)}&value=${encodeURIComponent(current.yaml)}`;
  if (url.length > MAX_URL) {
    await copy();
    status.textContent = "This entry is too long to send in a link, so the YAML is on your clipboard. Paste it into the GitHub editor that opens.";
    window.open(`${GITHUB}/new/${BRANCH}?filename=${encodeURIComponent(current.path)}`, "_blank", "noopener");
  } else {
    status.textContent = "GitHub opened in a new tab. Choose “Propose new file”, then “Create pull request”.";
    window.open(url, "_blank", "noopener");
  }
});

renderForm();
