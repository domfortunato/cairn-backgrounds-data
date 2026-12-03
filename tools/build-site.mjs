#!/usr/bin/env node
/**
 * Assemble the GitHub Pages site in _site/ (git-ignored):
 *   site/*                         the pages
 *   dist/*            -> data/     the built data, also a public JSON URL for apps
 *   tools/lib/<shared> -> lib/     browser-safe modules shared with the CLI tools
 *   yaml's browser build -> vendor/yaml/
 *
 *   node tools/build-site.mjs [--out _site]
 * Run npm run build first so dist/ is current.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { ROOT } from "./lib/repo.mjs";

/** Shared with the CLI tools; none of them may import a Node module. */
export const SHARED = ["kinds.mjs", "attribute.mjs", "text.mjs", "form-record.mjs", "yaml-format.mjs"];

export function buildSite(out = path.join(ROOT, "_site")) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, "site"), out, { recursive: true });
  fs.cpSync(path.join(ROOT, "dist"), path.join(out, "data"), { recursive: true });
  for (const f of SHARED) {
    const src = fs.readFileSync(path.join(ROOT, "tools/lib", f), "utf8");
    if (/from\s+["']node:|from\s+["'](?:yaml|ajv)/.test(src)) throw new Error(`tools/lib/${f} imports a Node-only module; the site cannot load it`);
    fs.writeFileSync(path.join(out, "lib", f), src);
  }
  const yamlDir = path.dirname(createRequire(import.meta.url).resolve("yaml/package.json"));
  fs.cpSync(path.join(yamlDir, "browser", "dist"), path.join(out, "vendor", "yaml"), { recursive: true });
  fs.writeFileSync(path.join(out, ".nojekyll"), "");
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const i = process.argv.indexOf("--out");
  const out = buildSite(i > 0 ? path.resolve(process.argv[i + 1]) : undefined);
  console.log(`Site assembled in ${path.relative(process.cwd(), out) || out}`);
}
