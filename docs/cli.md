# CLI reference

Use `artifact --help` for the command list and `artifact <command> --help` for options.

## IDs, storage and results

Every command emits one JSON object. Success has `ok: true`. Failure has `ok: false` and an `error` with a stable `code`, a `message`, and details such as an ID or field when available. Exit code `3` indicates a revision conflict. Exit code `1` indicates another error.

Commands take an artifact ID such as `release-review`. IDs start with a lowercase ASCII letter or digit and use lowercase ASCII letters, digits and hyphens. By default, an artifact lives at `.artifacts/<id>/` in the root of the current Git repository. Outside Git, `.artifacts/` is relative to the working directory. The project's Git ignore rules control whether the directory appears in Git status. The `create` response includes `artifactId` and the absolute directory `path`.

Run `artifact config set artifacts-dir ~/Artifacts` to use one artifact directory across all projects. The CLI saves the absolute path in `$XDG_CONFIG_HOME/agent-artifact/config.json` when `XDG_CONFIG_HOME` is an absolute path, and in `~/.config/agent-artifact/config.json` otherwise. You can remove this configuration file to restore project-local storage.

## Building a report

Create the report and its sections before adding blocks. This example uses a local screenshot, a video and a nonempty working tree diff.

```sh
artifact create release-review --title 'Export review'
artifact schema
artifact add arrow --help
artifact schema annotation
artifact add release-review section --id evidence --title 'Evidence'
artifact add release-review row --id screenshots --parent evidence
artifact add release-review image --id screen --parent screenshots --source ./capture.png --alt 'Export settings'
artifact add release-review arrow --id cue-arrow --parent screen --from 0.2,0.3 --to 0.5,0.6 --pattern dashed --description 'Export button'
artifact add release-review video --parent evidence --id demo --source ./demo.mov --title 'Export demo'
artifact add release-review cue --parent demo --start 00:01.250 --end 00:03 --description 'The progress indicator appears'
artifact outline release-review --depth 2
artifact get release-review --id cue-arrow --field description
artifact update release-review --id cue-arrow --if-revision 1 --field description --value 'The Export button'
git diff | artifact add release-review diff --parent evidence --title 'Patch' --input -
artifact validate release-review
artifact export release-review --format html
artifact export release-review --format md
```

## Editing and revisions

Each edit validates and atomically saves a new document revision. A filesystem lock coordinates local writers. Node changes return a `node` object, and media imports return an `asset` object. With `add ... image --source` or `add ... video --source`, the asset and node are saved together. Use `import` to register a reusable asset separately. Create the target of a finding reference before adding the finding.

`update`, `move` and `remove` take the node revision returned by `get` or `outline`. `move` accepts `--parent` and an optional sibling `--before` or `--after`. `get` and `update` support `--lines START:END` for text fields with 1-based inclusive positions in the stored text. `--value-json` updates arrays, objects, numbers and booleans. Use `--unset` to remove an optional field, such as a cue's end time. Use `artifact --help` to list commands and `artifact add --help` to choose a block. Both `artifact add image --help` and `artifact add release-review image --help` list the allowed parents, children and flags. Use `artifact schema image` for JSON properties. Direct flags override fields in `--data`, then `--input` supplies the content.

Reusing a removed node ID continues its revision sequence. Always use the revision returned by the CLI. The optional `removedRevisions` map in `artifact.json` retains only the last revision of each removed ID, including descendants.

Schema version 2 starts with an `artifact` root containing only titled sections. Version 1 manifests are unsupported. Use `create --description` or update the root description. Attach blocks to sections with `--parent`.

## Validation and export

`validate` checks the manifest, document structure, export requirements such as complete image comparisons, internal references, and the size and SHA-256 of every registered original. Inline links to built-in `#node:`, `#code:`, and `#diff:` anchors are checked locally. A valid artifact returns its `revision` and an empty `issues` array. If validation finds problems in a readable manifest, it exits with code `1` and puts the revision and issue list under `error` with code `VALIDATION_FAILED`. Missing or unparseable manifests use the usual structured read or schema errors. Validation runs offline without rendering, decoding media, or creating output files.

Exports verify originals even when a converted copy is cached. Importing the same bytes checks the existing original before deduplicating. On `ASSET_CORRUPT`, the CLI keeps the damaged file intact. Move it aside and restore the correct bytes at the reported path or import a verified copy under a fresh asset ID.

By default, `export` writes `exports/artifact.html` or `exports/markdown/index.md` within the artifact. Use `--out` to set the HTML file path or Markdown directory. Relative `--out` paths start in the working directory. Export returns the absolute output path in JSON, including the entry file path for Markdown.

When updating a Markdown export, the CLI removes obsolete generated media linked by the previous `index.md` after the new index is in place. Unrelated files in the destination are preserved. The byte count and `--max-size` cover the index and its exported assets.

Inline links to `#node:`, `#code:`, and `#diff:` targets must resolve at export time. HTML links to the exact line. Markdown places referenced line anchors at the start of the corresponding block to preserve the fenced source.

Open the single offline HTML file in a browser with JavaScript enabled. It embeds WebP, WebM, styles, scripts and Mermaid diagrams rendered as SVG. Exporting diagrams uses system WebKit on macOS and requires Chrome or Chromium on Linux. Set `BUN_CHROME_PATH` to select a Chrome or Chromium executable. Markdown exports `index.md` and relative assets, burns annotations into exported images, and retains fenced Mermaid source. The export result reports its byte count. `--max-size` accepts an optional limit in bytes.

## Document language

Set the language once with `create --lang`. The CLI stores the canonical tag in the root node's optional `data.lang` field. Use the root revision from `get` or `outline` to change it. For a newly created artifact the root revision is 1.

```sh
artifact create guide --title 'Руководство' --lang ru
artifact get guide --id root --field lang
artifact update guide --id root --if-revision 1 --field lang --value ru-RU
artifact export guide --format html
artifact export guide --format md
```

Language tags follow `Intl.getCanonicalLocales`. For example, `pt-br` becomes `pt-BR` and `ru_RU` is rejected. Without `lang`, both exports use `en`. Use `update` with `--field lang --unset` and the current root revision to restore that default.

HTML sets `<html lang>` to the full tag. Russian tags such as `ru` and `ru-RU` select Russian controls, accessibility labels and generated text in HTML and Markdown. Other languages use English labels. Metrics, numeric table cells and charts use the requested locale for number formatting. For example, `de-DE` uses English labels and displays `1234.5` as `1.234,5`. Table search and sorting use the document language.

The CLI preserves author text, units, code, identifiers and timecodes. Use `add … code --language` to select syntax highlighting independently.
