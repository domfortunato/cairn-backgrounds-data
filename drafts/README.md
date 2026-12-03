# drafts/

`npm run import` writes here: `_extracted.md` (the text the tools read from the source)
and one `<id>.yml` per background, with open questions as `# TODO` comments.

Drafts are schema-checked by `npm run validate` but never built into `dist/`. Review each
one against the source, settle its TODOs, then move it into `backgrounds/` or `tables/`.
Everything in this folder except this file is ignored by git.
