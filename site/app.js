// Browse, search and proofread the database. Reads data/bundle-all.json (the built dist/).
import { GITHUB, BRANCH } from "./config.js";
import { BACKGROUND_KINDS, recordPath } from "./lib/kinds.mjs";
import { licenseLabel } from "./lib/attribute.mjs";
import { esc, md, itemLabel, containerLabel, fieldChips } from "./lib/render.mjs";

const app = document.getElementById("app");
document.getElementById("repo-link").href = GITHUB;

const data = await (await fetch("data/bundle-all.json")).json();
const sources = data.sources;
const vocab = data.keywords ?? { groups: [], keywords: [] };
const kwLabel = Object.fromEntries(vocab.keywords.map((k) => [k.id, k.label]));

// One entry per record: backgrounds of every kind, then tables.
const entries = [];
for (const [kind, list] of Object.entries(data.backgrounds)) {
  for (const rec of list) entries.push({ kind, rec, tableKind: null });
}
for (const rec of data.tables ?? []) entries.push({ kind: "table", rec, tableKind: sources[rec.source]?.kind });
for (const e of entries) {
  e.key = `${e.kind}/${e.rec.source}/${e.rec.id}`;
  e.path = recordPath(e.kind, e.tableKind, e.rec.source, e.rec.id);
  e.label = e.kind === "table" ? "Table" : BACKGROUND_KINDS[e.kind]?.label ?? e.kind;
  e.text = JSON.stringify([e.rec.name, e.rec.description, e.rec.names, e.rec.items, e.rec.startingGear, e.rec.tables, e.rec.results, e.rec.abilities, e.rec.grants, e.rec.abilityChoice, (e.rec.keywords ?? []).map((k) => kwLabel[k])]).toLowerCase();
}

// --- reviewed state (this browser only) ---------------------------------------------
const REVIEWED = "cbd-reviewed";
const reviewed = new Set(JSON.parse(localStorage.getItem(REVIEWED) ?? "[]"));
const saveReviewed = () => localStorage.setItem(REVIEWED, JSON.stringify([...reviewed]));

// --- filters --------------------------------------------------------------------------
const FILTERS = "cbd-filters";
const filters = { q: "", kind: "", source: "", license: "", keywords: [], unreviewed: false, ...JSON.parse(sessionStorage.getItem(FILTERS) ?? "{}") };
const saveFilters = () => sessionStorage.setItem(FILTERS, JSON.stringify(filters));

function matches(e) {
  if (filters.kind && e.kind !== filters.kind) return false;
  if (filters.source && e.rec.source !== filters.source) return false;
  if (filters.license && e.rec.license?.id !== filters.license) return false;
  if (filters.unreviewed && reviewed.has(e.key)) return false;
  if (filters.keywords.length && !filters.keywords.every((k) => e.rec.keywords?.includes(k))) return false;
  const words = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((w) => e.text.includes(w));
}

const option = (value, label, selected) => `<option value="${esc(value)}"${selected ? " selected" : ""}>${esc(label)}</option>`;

function renderList() {
  const kinds = [...new Set(entries.map((e) => e.kind))];
  const shown = entries.filter(matches).sort((a, b) => a.label.localeCompare(b.label) || a.rec.name.localeCompare(b.rec.name));
  const usedKeywords = vocab.keywords.filter((k) => entries.some((e) => e.rec.keywords?.includes(k.id)));
  app.innerHTML = `
    <div class="controls" role="search">
      <input type="search" id="q" placeholder="Search names, text and items…" aria-label="Search" value="${esc(filters.q)}">
      <select id="kind" aria-label="Kind">${option("", "All kinds", !filters.kind)}${kinds.map((k) => option(k, k === "table" ? "Roll tables" : BACKGROUND_KINDS[k]?.label ?? k, filters.kind === k)).join("")}</select>
      <select id="source" aria-label="Source">${option("", "All sources", !filters.source)}${Object.entries(sources).map(([id, s]) => option(id, s.title, filters.source === id)).join("")}</select>
      <select id="license" aria-label="Licence">${option("", "Any licence", !filters.license)}${option("CC-BY-SA-4.0", "CC BY-SA 4.0", filters.license === "CC-BY-SA-4.0")}${option("CC-BY-4.0", "CC BY 4.0", filters.license === "CC-BY-4.0")}</select>
    </div>
    ${usedKeywords.length ? `<div class="keywords" aria-label="Keywords (editorial)">${usedKeywords.map((k) => `<button class="chip" data-kw="${esc(k.id)}" aria-pressed="${filters.keywords.includes(k.id)}" title="${esc(k.description)}">${esc(k.label)}</button>`).join("")}</div>` : ""}
    <div class="summary ui">
      <span>${shown.length} of ${entries.length} records</span>
      <span><label><input type="checkbox" id="unreviewed" style="width:auto" ${filters.unreviewed ? "checked" : ""}> Not yet reviewed only</label>
      · <strong>${[...reviewed].filter((k) => entries.some((e) => e.key === k)).length}</strong> of ${entries.length} reviewed in this browser</span>
    </div>
    <ul class="list">${shown.map((e) => `<li><a class="card${reviewed.has(e.key) ? " reviewed" : ""}" href="#/r/${esc(e.key)}">
      <div class="name">${esc(e.rec.name)}</div>
      <div class="meta"><span class="badge">${esc(e.label)}</span> ${esc(sources[e.rec.source]?.title ?? e.rec.source)}${rollNote(e) ? ` · ${esc(rollNote(e))}` : ""}</div>
      ${e.rec.keywords?.length ? `<div class="meta">${e.rec.keywords.map((k) => esc(kwLabel[k] ?? k)).join(" · ")}</div>` : ""}
    </a></li>`).join("") || `<li class="empty">Nothing matches.</li>`}</ul>`;

  const on = (id, ev, fn) => document.getElementById(id).addEventListener(ev, fn);
  on("q", "input", (ev) => { filters.q = ev.target.value; saveFilters(); rerenderKeepingFocus("q"); });
  for (const id of ["kind", "source", "license"]) on(id, "change", (ev) => { filters[id] = ev.target.value; saveFilters(); renderList(); });
  on("unreviewed", "change", (ev) => { filters.unreviewed = ev.target.checked; saveFilters(); renderList(); });
  for (const b of app.querySelectorAll("[data-kw]")) b.addEventListener("click", () => {
    const k = b.dataset.kw;
    filters.keywords = filters.keywords.includes(k) ? filters.keywords.filter((x) => x !== k) : [...filters.keywords, k];
    saveFilters(); renderList();
  });
}

function rerenderKeepingFocus(id) {
  const el = document.getElementById(id);
  const pos = el.selectionStart;
  renderList();
  const again = document.getElementById(id);
  again.focus();
  again.setSelectionRange(pos, pos);
}

function rollNote(e) {
  const r = e.rec;
  if (e.kind === "barebones") return `d100: ${r.roll}`;
  if (e.kind === "liminal-horror") return `${r.type}${r.roll ? ` ${r.roll}` : ""}`;
  if (e.kind === "glowburn-and-radscars") return r.type === "birth-augur" ? `${r.hp} HP · ${r.roll}` : "archetype";
  if (e.kind === "table") return r.die;
  return "";
}

// --- one record -------------------------------------------------------------------------
const items = (list = [], containers = []) => (list.length || containers.length)
  ? `<ul class="items">${list.map((i) => `<li>${itemLabel(i)}${fieldChipsProof(i)}</li>`).join("")}${containers.map((c) => `<li>${containerLabel(c)} <span class="badge">${esc(c.kind ?? "container")}</span>${fieldChipsProof(c)}</li>`).join("")}</ul>`
  : `<p class="empty">None.</p>`;
let proof = false;
const fieldChipsProof = (o) => (proof ? ` <span class="proof">${fieldChips(o)}</span>` : "");

function body(e) {
  const r = e.rec;
  const out = [];
  if (r.description) out.push(`<p>${md(r.description)}</p>`);
  if (e.kind === "2e") {
    if (r.names?.length) out.push(`<h3>Names</h3><p>${r.names.map(esc).join(", ")}</p>`);
    out.push(`<h3>Starting gear</h3><p class="meta">Gold: ${esc(r.startingGold)}${r.extraBonds ? ` · ${r.extraBonds} extra Bonds roll(s)` : ""}</p>${items(r.startingGear, r.containers)}`);
    for (const t of r.tables ?? []) {
      out.push(`<h3>${esc(t.die)}: ${esc(t.question)}</h3><ol class="options">${t.options.map((o) => `<li>${md(o.description)}${o.bonusGold ? ` <span class="badge">+${o.bonusGold} gold</span>` : ""}${o.gearBudget ? ` <span class="badge">${o.gearBudget} gp of gear</span>` : ""}${(o.items?.length || o.containers?.length) ? items(o.items, o.containers) : ""}</li>`).join("")}</ol>`);
    }
  } else if (e.kind === "table") {
    out.push(`<h3>Roll ${esc(r.die)}</h3><ul class="items">${r.results.map((x) => {
      const what = x.text ? md(x.text) : x.item ? itemLabel(x.item) + fieldChipsProof(x.item) : x.container ? containerLabel(x.container) : "";
      const link = x.table ? ` → <a href="#/r/table/${esc(r.source)}/${esc(x.table)}">${esc(x.table)}</a>` : "";
      return `<li><strong>${x.range[0] === x.range[1] ? x.range[0] : `${x.range[0]}–${x.range[1]}`}</strong> ${what}${link}</li>`;
    }).join("")}</ul>`);
  } else {
    out.push(`<h3>${e.kind === "glowburn-and-radscars" && r.type === "archetype" ? "Starting gear" : "Items"}</h3>${items(r.items ?? r.startingGear, r.containers)}`);
    if (r.grants?.length) out.push(`<h3>Also grants</h3><ul>${r.grants.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>`);
    if (r.abilities?.length) out.push(`<h3>Starting abilities</h3><ul>${r.abilities.map((a) => `<li>${md(a)}</li>`).join("")}</ul>`);
    if (r.abilityChoice) out.push(`<h3>Additional ability</h3><p>${md(r.abilityChoice.instruction)}</p><ul>${r.abilityChoice.options.map((o) => `<li><strong>${esc(o.name)}</strong>: ${md(o.text)}</li>`).join("")}</ul>`);
    if (r.appearanceTable) out.push(`<h3>Appearance</h3><p><a href="#/r/table/${esc(r.source)}/${esc(r.appearanceTable)}">Roll on the appearance table</a></p>`);
  }
  return out.join("");
}

function renderRecord(key) {
  const e = entries.find((x) => x.key === key);
  if (!e) { app.innerHTML = `<p>No such record. <a href="#/">Back to the list</a></p>`; return; }
  const r = e.rec;
  const a = r.attribution;
  const src = sources[r.source];
  const editUrl = `${GITHUB}/edit/${BRANCH}/${e.path}`;
  const issue = new URL(`${GITHUB}/issues/new`);
  issue.searchParams.set("template", "correction.yml");
  issue.searchParams.set("title", `Correction: ${r.name} (${e.label})`);
  issue.searchParams.set("record", e.key);
  issue.searchParams.set("path", e.path);
  issue.searchParams.set("page", location.href);

  app.innerHTML = `
    <p class="ui"><a href="#/">← All records</a></p>
    <article class="record${proof ? " proof" : ""}">
      <div class="meta"><span class="badge">${esc(e.label)}</span> ${esc(src?.title ?? r.source)}${rollNote(e) ? ` · ${esc(rollNote(e))}` : ""} · <span class="badge">${esc(licenseLabel(r.license))}</span></div>
      <h2>${esc(r.name)}</h2>
      ${r.keywords?.length ? `<div class="keywords">${r.keywords.map((k) => `<span class="chip">${esc(kwLabel[k] ?? k)}</span>`).join("")} <span class="editorial">Keywords are editorial, not part of the source.</span></div>` : ""}
      ${body(e)}
      <div class="credit">
        <p>${esc(a.text)}</p>
        <p class="support">Support the author: ${a.support.map((s) => `<a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>`).join(" · ")}</p>
        <p class="meta">Source text: <a href="${esc(a.sourceUrl)}" rel="noopener">${esc(a.sourceUrl)}</a> · ${esc(a.copyright)}${a.transcribedBy?.length ? ` · Transcribed by ${a.transcribedBy.map(esc).join(", ")}` : ""}</p>
        <p class="meta">Changes: ${esc(a.changes)}</p>
      </div>
      <div class="toolbar ui">
        <label><input type="checkbox" id="reviewed" style="width:auto" ${reviewed.has(e.key) ? "checked" : ""}> Reviewed against the source</label>
        <button id="proof" aria-pressed="${proof}">${proof ? "Hide" : "Show"} stored fields</button>
        <a class="button" href="${esc(editUrl)}" rel="noopener">Edit on GitHub</a>
        ${e.kind !== "table" ? `<a class="button" href="submit.html#edit=${encodeURIComponent(e.key)}">Correct in the form</a>` : ""}
        <a class="button" href="${esc(issue.href)}" rel="noopener">Report a problem</a>
      </div>
      ${proof ? `<h3>Stored record</h3><pre>${esc(JSON.stringify(r, null, 2))}</pre>` : ""}
    </article>`;
  document.getElementById("reviewed").addEventListener("change", (ev) => {
    if (ev.target.checked) reviewed.add(e.key); else reviewed.delete(e.key);
    saveReviewed();
  });
  document.getElementById("proof").addEventListener("click", () => { proof = !proof; renderRecord(key); });
}

function route() {
  const m = location.hash.match(/^#\/r\/(.+)$/);
  if (m) { renderRecord(decodeURIComponent(m[1])); window.scrollTo(0, 0); } else renderList();
}
addEventListener("hashchange", route);
route();
