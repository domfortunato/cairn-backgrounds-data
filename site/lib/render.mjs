// Small, safe HTML helpers for the site. Every string from the data is escaped first;
// the only markup added back is the source's own **bold** and _italic_.
import { formatItem, formatContainer } from "./form-record.mjs";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Escape, then render the source's markdown emphasis. */
export function md(s) {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(“"'—-])_([^_]+)_(?=$|[\s.,;:!?)”"'—-])/g, "$1<em>$2</em>");
}

/** "Taser (d6, non-lethal)", as the item reads in print. */
export const itemLabel = (item) => esc(formatItem(item));
export const containerLabel = (c) => esc(formatContainer(c));

/** The stored fields of an item, for proofreading. */
export function fieldChips(obj) {
  return Object.entries(obj)
    .filter(([k]) => k !== "name")
    .map(([k, v]) => `<code class="chip">${esc(k)}: ${esc(Array.isArray(v) ? v.join(", ") : v)}</code>`)
    .join(" ");
}

export const h = (tag, attrs, ...children) => {
  const a = Object.entries(attrs ?? {}).filter(([, v]) => v !== false && v != null).map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`)).join("");
  return `<${tag}${a}>${children.flat().join("")}</${tag}>`;
};
