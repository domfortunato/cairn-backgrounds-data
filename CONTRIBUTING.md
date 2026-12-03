# Contributing

Thanks for adding to the database. It only works if every record is something an app can
ship without legal or editorial worries, so a few rules are firm.

## The rules

1. **CC BY-SA 4.0 or CC BY 4.0 only.** The source must state one of those licences, in the
   book, on its page or in its files. "Free to download" is not a licence. Records carry the
   source's own licence. If the art is under different terms, say so
   in the source's `excluded` field. Art is never included.
2. **Transcribe, never rewrite.** Descriptions, questions, options, names and item text are
   the source's own words, typos included. Do not paraphrase, tidy, summarise or have an AI
   write or "clean up" anything. `npm run check:verbatim` compares the stored text with the
   source text. If something is wrong, fix it by checking the source again.
3. **Credit completely.** Every record carries its own `license` and `attribution` blocks,
   including at least one link where people can **support the author** (buy their work).
   The tools fill these in from the source file; the validator rejects records whose credit
   is missing, blank or disagrees with the source.
4. **One source per pull request.** That keeps review possible.
5. **Keywords are editorial.** A background's `keywords` must come from `keywords.yml`; they
   are ours, not the author's, and the tools add a note saying so to `attribution.changes`.
   Propose a new keyword in its own pull request, with a one-line description.

## Submit with the web form

For one record, or a correction, you don't need to install anything. The website's
**Submit** page lists the sources already in the database. Choose one and the form shows
that kind's fields. Type or paste each field exactly as the source prints it, with items
one per line (`Taser (d6, non-lethal)`, `Leather rucksack (+4 slots)`), and watch the YAML
preview: it carries the source's licence and credit for you, and lists any problems.
**Open a pull request on GitHub** opens GitHub's editor with the file filled in; choose
"Propose new file", then "Create pull request". Very long entries are copied to your
clipboard instead, to paste into the editor that opens.

To correct a record, open it on the site and choose **Correct in the form** (or **Edit on
GitHub** to change the YAML directly). If the form cannot hold everything in that record, it
says so; use Edit on GitHub then.

You don't need to run the build: CI builds `dist/` to test your pull request, and rebuilds
and commits it after merge.

## Add a source

Create `sources/<id>.yml`, where `<id>` is a lowercase slug of the publication title:

```yaml
id: my-backgrounds
title: My Backgrounds for Cairn
kind: 2e                                                # the background kind it publishes (tools/lib/kinds.mjs)
authors:
  - Author Name
url: https://author.itch.io/my-backgrounds            # where the text is published
support:                                                # where to buy or tip; at least one
  - label: "itch.io: My Backgrounds for Cairn"
    url: https://author.itch.io/my-backgrounds
copyright: © Author Name
license:                                                # or CC-BY-4.0 with https://creativecommons.org/licenses/by/4.0/
  id: CC-BY-SA-4.0
  url: https://creativecommons.org/licenses/by-sa/4.0/
attribution: My Backgrounds for Cairn by Author Name, licensed CC BY-SA 4.0 (https://author.itch.io/my-backgrounds).
changes: >-
  Transcribed from the PDF into structured data. Items, their stats, bonus gold
  and companions are recorded as fields; text formatting is not kept. Wording is unchanged.
firstParty: false
excluded: The art is not covered by the text licence and is not included.
```

## Import from a PDF or markdown file

```
npm install
npm run import -- "path/to/My Backgrounds.pdf" --source my-backgrounds
```

Options:
- `--format barebones` reads the Barebones d100 layout instead of 2e.
- `--pages 3-18` reads only those pages.
- `--columns 2` reads two-column pages in column order.
- `--keep-emphasis` keeps PDF bold as `**markdown**`.
- `--format <kind>` overrides the layout to parse; by default it is the source's `kind`.
- `--ocr` reads an image-only PDF (no text layer) with [Tesseract](https://github.com/tesseract-ocr/tesseract),
  which must be installed (`winget install UB-Mannheim.TesseractOCR`, `apt install tesseract-ocr`
  or `brew install tesseract`; or set `TESSERACT` to its path).

### OCR drafts must be proofread

OCR misreads text: a dropped space ("Asmasher"), a comma for a semicolon, a garbled stat.
It cannot see italics, so it cannot tell which items are petty. Every OCR draft therefore
carries a `# TODO: Proofread against page N` comment. Before moving a draft out of
`drafts/`, a person compares every field with the printed page (render it with
`node tools/import/render-pages.mjs <file.pdf> --out drafts/pages --pages N`), fixes what
OCR got wrong by reading the page again, never by guessing, and sets `petty: true` on
italic items. `check:verbatim` cannot help here: it compares with the OCR text itself.
Keep page images out of the repository.

The import runs four steps:

1. **Extracts the text.** It reads the PDF's text layer and rebuilds roll tables from the
   positions of the text. It does no OCR, so a scanned image will not work. The result goes to
   `drafts/<source>/_extracted.md`; read it to see what the tools saw.
2. **Parses each background.** It recognises the cairnrpg.com layout: `# Name`, a flavour
   paragraph, `Starting Gear`, `Names`, and "dN Question" tables.
3. **Writes drafts.** Each background becomes `drafts/<source>/<id>.yml`, with the full
   licence and attribution blocks. Anything the tools could not decide is listed as a `# TODO`
   at the top of the file.
4. **Checks the drafts.** Every prose string must appear in the extracted text, and every
   draft must pass the schema.

## Review each draft

- Read it side by side with the source.
- Settle every `TODO`. Most ask whether a **bold** word is an item ("is **Courage** an
  item?"). Add or remove entries in `items` to match what the option actually grants.
- Check item stats. Stats come from the source's parentheticals, such as "(d10, _bulky_)".
  Record only what the source prints.
- Use `gearBudget` for "take N gp worth of items from the gear table", and `bonusGold` for
  extra coin.
- Put a beast or vehicle with its own slots under `containers`, not `items`.
- Delete the `# DRAFT`/`# TODO` header and move the file to
  `backgrounds/2e/<source>/` (or `backgrounds/barebones/<source>/`, `tables/barebones/<source>/`).

## Check and build

```
npm run validate         # schemas, credit, folder/id/source agreement, table shapes
npm run check:verbatim -- --records backgrounds/2e/<source> --against drafts/<source>/_extracted.md
npm test
npm run build            # regenerates dist/ and ATTRIBUTION.md; commit the result
```

CI runs `validate`, then builds `dist/` and runs `test` on every pull request. After a merge
to `main` it rebuilds `dist/` and `ATTRIBUTION.md` and commits them if they changed, then
publishes the website. Committing your own rebuilt `dist/` is still welcome; `npm run
check:build` tells you whether it is current. A weekly job re-checks the first-party records against cairnrpg.com, so it
notices when the upstream text changes.

## Writing a record by hand

That's fine, as long as it is transcribed from the source. Copy an existing record of the
same kind as a template; the schemas in `schema/` document every field. To build the
`license` and `attribution` blocks, copy them from a record of the same source and change
`title` and, if it differs, `sourceUrl`.

## Pull request checklist

The pull request template asks you to confirm:

- the source is published under CC BY-SA 4.0 or CC BY 4.0, and where it says so;
- every text field was transcribed from the source, not rewritten;
- the source lists where to support its author;
- `npm run validate` and `npm test` pass (CI checks this too; `dist/` is rebuilt on merge).
