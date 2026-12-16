# agent-artifact

A JSON-first CLI for agents to create, edit and export portable artifacts. An artifact directory contains `artifact.json` and immutable originals in `assets/`. It can be tracked in Git. Ignore `.artifact-cache/` if the directory sits outside this repository.

## Build and test

Development and release builds use the Bun Canary pinned in `.bun-version`. Install it with `bash scripts/install-bun.sh ~/.local/bin` and put `~/.local/bin` on `PATH`. Put FFmpeg and ffprobe on `PATH`, then run the same checks as CI.

```sh
bun ci
bun fmt --check src tests scripts package.json tsconfig.json
bun run check
bun lint --type-aware --max-warnings=0 src tests scripts
bun test
bun run build
ARTIFACT_TEST_BIN=./dist/artifact bun test
```

The bundled release places both media tools beside `artifact`. `ARTIFACT_FFMPEG` and `ARTIFACT_FFPROBE` can select other development builds. A build supporting VP9, Opus, and animated WebP is recommended. `scripts/build-media.sh` builds the pinned release tools and collects their source and notices.

Install Chromium or Chrome and run `bun run test:browser` for the offline export checks. `Bun.WebView` discovers the browser or uses the executable set in `ARTIFACT_TEST_BROWSER_PATH`. Set `ARTIFACT_TEST_BIN` to run the tests against a compiled executable.

### Develop with Apple container

Build the development image and open a shell with the source, tests, and scripts mounted from your checkout.

```sh
container build -t agent-artifact-dev .
container run --rm -it \
  -v "$PWD/src:/app/src" \
  -v "$PWD/tests:/app/tests" \
  -v "$PWD/scripts:/app/scripts" \
  agent-artifact-dev
```

Run `bun run check`, `bun test`, or `bun run build` in the shell. Rebuild the image after changing the Bun pin, dependencies, or project configuration. Browser checks require Chromium or Chrome in the environment running Bun.

## Runnable examples

Download the [complete offline demo](demo/artifact.html) and open it in a browser to explore every block in one Russian-language review. The [manifest](demo/artifact.json) shows how the blocks, media and references fit together.

To rebuild the demo, copy `demo/artifact.json` and `demo/assets/` into a fresh `demo/` directory in your artifact storage (by default, `.artifacts/demo/`). Run `artifact export demo --format html` to write `exports/artifact.html` inside that directory.

Each example includes an offline preview, a tree, JSON block data and individual CLI commands to reproduce both exports. Run them from the repository root.

- [Review of the export size check](examples/review/README.md)
- [Sharing an offline report](examples/research/README.md)
- [Export timing with a warm cache](examples/benchmark/README.md)
- [Checking an offline export](examples/implementation/README.md)
- [Export progress appears stalled](examples/bug-report/README.md)
- [Choosing a report format](examples/decision/README.md)

## CLI for agents

Every command emits one JSON object. Success has `ok: true`. Failure has `ok: false` and an `error` with a stable `code`, a `message`, and details such as an ID or field when available. Exit code `3` indicates a revision conflict. Exit code `1` indicates another error.

Commands take an artifact ID such as `release-review`. IDs start with a lowercase ASCII letter or digit and use lowercase ASCII letters, digits and hyphens. By default, an artifact lives at `.artifacts/<id>/` in the root of the current Git repository. Outside Git, `.artifacts/` is relative to the working directory. The project's Git ignore rules control whether the directory appears in Git status. The `create` response includes `artifactId` and the absolute directory `path`.

Run `artifact config set artifacts-dir ~/Artifacts` to use one artifact directory across all projects. The CLI saves the absolute path in `$XDG_CONFIG_HOME/agent-artifact/config.json` when `XDG_CONFIG_HOME` is an absolute path, and in `~/.config/agent-artifact/config.json` otherwise. You can remove this configuration file to restore project-local storage.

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

By default, `export` writes `exports/artifact.html` or `exports/markdown/index.md` within the artifact. Use `--out` to set the HTML file path or Markdown directory. Relative `--out` paths start in the working directory. Export returns the absolute output path in JSON, including the entry file path for Markdown.

When updating a Markdown export, the CLI removes obsolete generated media linked by the previous `index.md` after the new index is in place. Unrelated files in the destination are preserved. The byte count and `--max-size` cover the index and its exported assets.

Inline links to `#node:`, `#code:`, and `#diff:` targets must resolve at export time. HTML links to the exact line. Markdown places referenced line anchors at the start of the corresponding block to preserve the fenced source.

`update`, `move` and `remove` take the node revision returned by `get` or `outline`. `move` accepts `--parent` and an optional sibling `--before` or `--after`. `get` and `update` support `--lines START:END` for text fields with 1-based inclusive positions in the stored text. `--value-json` updates arrays, objects, numbers and booleans. Use `--unset` to remove an optional field, such as a cue's end time. Use `artifact --help` to list commands and `artifact add --help` to choose a block. Both `artifact add image --help` and `artifact add release-review image --help` list the allowed parents, children and flags. Use `artifact schema image` for JSON properties. Direct flags override fields in `--data`, then `--input` supplies the content.

Use `list` for short bullet points or numbered items, `steps` for instructions with nested code or images, `checklist` for completion states and `timeline` for dated or timed events.

Reusing a removed node ID continues its revision sequence. Always use the revision returned by the CLI. The optional `removedRevisions` map in `artifact.json` retains only the last revision of each removed ID, including descendants.

Schema version 2 starts with an `artifact` root containing only titled sections. Version 1 manifests are unsupported. Use `create --description` or update the root description. Attach blocks to sections with `--parent`.

`validate` checks the manifest, document structure, export requirements such as complete image comparisons, internal references, and the size and SHA-256 of every registered original. Inline links to built-in `#node:`, `#code:`, and `#diff:` anchors are checked locally. A valid artifact returns its `revision` and an empty `issues` array. If validation finds problems in a readable manifest, it exits with code `1` and puts the revision and issue list under `error` with code `VALIDATION_FAILED`. Missing or unparseable manifests use the usual structured read or schema errors. Validation runs offline without rendering, decoding media, or creating output files.

Exports verify originals even when a converted copy is cached. Importing the same bytes checks the existing original before deduplicating. On `ASSET_CORRUPT`, the CLI keeps the damaged file intact. Move it aside and restore the correct bytes at the reported path or import a verified copy under a fresh asset ID.

### Document language

Set the language once with `create --lang`. The CLI stores the canonical tag in the root node's optional `data.lang` field. Use the root revision from `get` or `outline` to change it. For a newly created artifact the root revision is 1.

```sh
artifact create guide --title 'Руководство' --lang ru
artifact get guide --id root --field lang
artifact update guide --id root --if-revision 1 --field lang --value ru-RU
artifact export guide --format html
artifact export guide --format md
```

Language tags follow `Intl.getCanonicalLocales`. For example, `pt-br` becomes `pt-BR` and `ru_RU` is rejected. Without `lang`, both exports use `en`. Use `update` with `--field lang --unset` and the current root revision to restore that default. Existing v2 files need no migration. Older CLI builds with a strict schema may reject a manifest that includes `lang`.

HTML sets `<html lang>` to the full tag. Russian tags such as `ru` and `ru-RU` select Russian controls, accessibility labels and generated text in HTML and Markdown. Other languages use English labels. Metrics, numeric table cells and charts use the requested locale for number formatting. For example, `de-DE` uses English labels and displays `1234.5` as `1.234,5`. Table search and sorting use the document language.

The CLI preserves author text, units, code, identifiers and timecodes. Use `add … code --language` to select syntax highlighting independently.

### Saving edits

Each edit validates and atomically saves a new document revision. A filesystem lock coordinates local writers. Node changes return a `node` object, and media imports return an `asset` object. With `add ... image --source` or `add ... video --source`, the asset and node are saved together. Use `import` to register a reusable asset separately. Create the target of a finding reference before adding the finding.

### Content and export

- Sections have titles, optional inline descriptions and ordered children. Rows group visual content and wrap at narrower widths. Text blocks hold one paragraph of inline Markdown. Lists, code, Mermaid and media have their own block types.
- `artifact schema chart` describes the typed series payload. `artifact add … chart --input series.json` reads an array of series with `name` and `{x,y}` points. Bar, line, area, scatter, donut and pie charts are supported. Missing values use `null`.
- Annotation geometry uses fractions of the image width and height. Lines can carry arrows or dots on either end. Frames and lines accept a stroke color, thickness and dash pattern. Annotation descriptions are listed under their image.
- Open the single offline HTML file in a browser with JavaScript enabled. It embeds WebP, WebM, styles, scripts and Mermaid diagrams rendered as SVG. Exporting diagrams uses system WebKit on macOS and requires Chrome or Chromium on Linux. Set `BUN_CHROME_PATH` to select a Chrome or Chromium executable. Markdown exports `index.md` and relative assets, burns annotations into exported images, and retains fenced Mermaid source. The export result reports its byte count. `--max-size` accepts an optional limit in bytes.

The release workflow targets macOS x64 and ARM64, and Linux x64 and ARM64 with glibc or musl. The musl binaries require `libgcc` and `libstdc++` from the host, available on Alpine with `apk add libgcc libstdc++`. A `v*` tag triggers publication of the tested archives, checksums and media source bundle in GitHub Releases. The project is MIT-licensed. Bundled components retain their own licenses.

### Export code

[src/render/export.ts](src/render/export.ts) selects the format, counts bytes, and writes the result. For HTML, [page.ts](src/render/html/page.ts) assembles the standalone document and [node.ts](src/render/html/node.ts) dispatches each document node to its renderer.

The HTML design system shares color, typography, and spacing tokens. At the default browser font size, main text uses 20px. Code blocks, diffs, captions, and metadata use 16px. Headings scale with the viewport. Exports follow the reader's light or dark preference and use the system interface and monospace fonts. [Design tokens](src/render/html/tokens.css).

- Reuse `.block` or a `<figure>` for a panel. Use `.row` for wrapping, equal-height blocks. Rows have stable IDs and revisions. Use `artifact schema row` to discover allowed blocks. Column counts are automatic. Comparisons use the same grid. [Layout styles](src/render/html/style.css).
- Build lists with `reportList` and `listRow`. Report lists, annotations, findings, and video cues share a label column, spacing, and separators. Video adds its interaction styles. [List markup](src/render/html/elements.ts), [list styles](src/render/html/list.css), [video styles](src/render/html/video/style.css).
- Use native buttons. The default button has a border. Use `data-variant="primary"` or `data-variant="accent"` for emphasis. For icon-only controls, use `.icon-button` for a square target and provide a localized `aria-label`. [Control styles](src/render/html/controls.css).

Each interactive component keeps its `render.ts`, `client.js`, and component styles together. Use `data-*` attributes for JavaScript hooks and register the styles, scripts and localized labels for each block in the HTML page renderer. Each export includes the components used by that report. The Base64 helper streams each original once. Repeated images and videos share the embedded data. An image used for comparison or annotation keeps lossless quality throughout the HTML report. [HTML renderers](src/render/html), [page assembly](src/render/html/page.ts), [media embedding](src/render/html/data-url.ts).

Block headings in the offline HTML link directly to their stable node IDs.

HTML shows a table of contents for two or more sections, including nested sections. It tracks the current section. On small screens, outlines with more than three entries start collapsed.

While scrolling, the reader sees reading progress and a return link after the first screen.

## Block reference

The agent selects content and document order. The renderer owns the icon, favicon, contents, typography, spacing and column layout. The root title appears in the header and the HTML page title. Only section headings enter the contents.

```text
artifact
  section
    text
    row
      metric
      metric
    section
      chart
```

Create a row like any other node. Address it by ID when adding, reordering or moving its children. Each member is a single block. Allowed types are `text`, `list`, `image`, `video`, `chart`, `metric`, `callout`, `properties`, `quote` and `checklist`. Comparisons occupy a full row. Markdown follows document order.

### Data and summaries

Use `artifact add <artifact-id> <type> --parent <section> --data '{...}'` for structured properties. Every type is available through `artifact schema <type>`.

- `metric` takes a title, numeric value and optional baseline, unit and decimals (0–10). The signed change uses the original unit.

- `callout` accepts inline text, an optional title and kind (note, tip, success, warning or danger).

- `properties` takes an optional title and an array of `entries`, each with a label and a value.

- `table` accepts `columns` with label, kind (text or number), optional unit and decimals. Supply rectangular `rows` of strings, numbers or null for missing cells.

Select a table heading to sort. Repeating the selection reverses the order. Missing values stay last.

Every table supports sorting. Tables with at least 10 rows also offer local search across displayed values.

Focus a chart point or touch it to read the exact value.

Select a legend entry to hide or restore a series. The axis ranges and underlying data stay fixed.

Use `unit` and `decimals` to format chart values. Cartesian charts accept optional `thresholds`, an array of numeric value and label pairs. The axis includes every threshold.

The `donut` chart uses the same single series of nonnegative values as `pie`. The `area` chart shades each continuous run to zero. Null values break the fill.

### Groups and sequences

- `details` groups blocks under a required title. Following a link to a child reveals its container. Markdown retains the expanded content.

- `tabs` contains titled `tab` nodes with blocks. Arrow keys, Home and End switch panels.

- `checklist` contains `check` nodes with inline text and a boolean `done` flag (or `--done` on the CLI). The exported count reflects the saved state.

- `steps` contains ordered `step` nodes with title, optional inline description and child blocks such as code or images.

- `timeline` keeps `event` nodes in author order. Events take a time or date label in `time`, a title and an optional description.

### Attribution

- Set the root `sources` field to an array of `{id, title, url}` objects with HTTP(S) links using `update --value-json`. Add `citations` (source IDs) to text and callout blocks. Sources are numbered in the supplied order, with return links to each citing block.

- `quote` takes inline text, an optional author, title and source IDs in `citations`.

### Media

Select an image with a pointer, Enter or Space to open the viewer. Use the mouse wheel or pinch on a trackpad to zoom around the pointer. Drag or scroll with two fingers to pan. With the image area focused, use `+` and `-` to zoom and `0` to fit. Click outside the viewer, select the × icon or press Escape to return.

- `gallery` contains images with their own captions and notes. HTML offers previous and next controls. Markdown preserves the sequence.

The Annotations checkbox toggles the image overlay and stays in sync with the viewer. Descriptions remain accessible beside the enlarged image or below it on narrow screens.

Focus an annotation description to isolate its shape. Selecting the shape focuses its description.

Links to cue IDs seek to the recorded start time without starting playback.

Drag across a slider comparison or focus the divider and use the arrow keys. Links to either caption reveal the corresponding side.

Use the mouse wheel or pinch on a trackpad to zoom both images together in either comparison layout. Drag a zoomed image or scroll with two fingers to pan. Drag the divider itself to adjust the split while zoomed. With the comparison focused, use `+`, `-` and `0` to zoom in, zoom out and reset.

Check Difference to hide annotations and apply the browser’s difference blend mode to the slider images. Black indicates a match at the current scale. For equal pixel dimensions the exporter calculates the percentage of differing pixels once per image pair and caches the result. It compares the first frames on white, before annotations. Different resolutions or an unavailable decoder leave the visual comparison available without a percentage. Images with different aspect ratios are shown side by side.

### Code, patches and findings

The HTML highlighter recognizes common keywords, comments, strings and numbers in JS/TS, JSON, Python, shell and several C-like languages. Unknown languages remain plain text.

Code and diff blocks accept `highlights` with line and optional inclusive endLine. Use original line numbers. Diffs require side (before or after) and a path for multi-file patches.

Optional `comments` use the same line, side and path convention and a text field. Source copying and Markdown fences exclude comments.

Each file in an HTML patch can be collapsed independently. Following a line link opens the file again.

The unified patch keeps original line numbers and colors added and removed lines. Only commented, highlighted or explicitly referenced lines receive anchors. Syntax highlighting is reserved for code blocks.

Findings have a saved status (open by default, fixed, accepted or wontfix). Readers cannot change it.

Groups of at least three findings include a summary by severity and status. Filters appear for fields with multiple values in those groups. Following a link to a hidden finding clears the filters.

Evidence includes return links to its findings. Following a reference reveals hidden content, including nested details and tab panels.
