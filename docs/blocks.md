# Block reference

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

Block headings in the offline HTML link directly to their stable node IDs.

HTML shows a table of contents for two or more sections, including nested sections. It tracks the current section. On small screens, outlines with more than three entries start collapsed.

While scrolling, the reader sees reading progress and a return link after the first screen.

Create a row like any other node. Address it by ID when adding, reordering or moving its children. Each member is a single block. Allowed types are `text`, `list`, `image`, `video`, `chart`, `metric`, `callout`, `properties`, `quote` and `checklist`. Comparisons occupy a full row. Markdown follows document order.

## Data and summaries

Use `artifact add <artifact-id> <type> --parent <section> --data '{...}'` for structured properties. Every type is available through `artifact schema <type>`.

- `metric` takes a title, numeric value and optional baseline, unit and decimals (0–10). The signed change uses the original unit.

- `callout` accepts inline text, an optional title and kind (note, tip, success, warning or danger).

- `properties` takes an optional title and an array of `entries`, each with a label and a value.

- `table` accepts `columns` with label, kind (text or number), optional unit and decimals. Supply rectangular `rows` of strings, numbers or null for missing cells.

Select a table heading to sort. Repeating the selection reverses the order. Missing values stay last.

Tables with at least 10 rows also offer local search across displayed values.

Use `artifact add … chart --input series.json` for an array of series with `name` and `{x,y}` points. Bar, line, area, scatter, donut and pie charts are supported. Missing values use `null`.

Focus a chart point or touch it to read the exact value.

Select a legend entry to hide or restore a series. The axis ranges and underlying data stay fixed.

Use `unit` and `decimals` to format chart values. Cartesian charts accept optional `thresholds`, an array of numeric value and label pairs. The axis includes every threshold.

The `donut` chart uses the same single series of nonnegative values as `pie`. The `area` chart shades each continuous run to zero. Null values break the fill.

## Groups and sequences

- `list` contains short `item` blocks. Use `--ordered` for a numbered list.

- `details` groups blocks under a required title. Following a link to a child reveals its container. Markdown retains the expanded content.

- `tabs` contains titled `tab` nodes with blocks. Arrow keys, Home and End switch panels.

- `checklist` contains `check` nodes with inline text and a boolean `done` flag (or `--done` on the CLI). The exported count reflects the saved state.

- `steps` contains ordered `step` nodes with title, optional inline description and child blocks such as code or images.

- `timeline` keeps `event` nodes in author order. Events take a time or date label in `time`, a title and an optional description.

## Attribution

- Set the root `sources` field to an array of `{id, title, url}` objects with HTTP(S) links using `update --value-json`. Add `citations` (source IDs) to text and callout blocks. Sources are numbered in the supplied order, with return links to each citing block.

- `quote` takes inline text, an optional author, title and source IDs in `citations`.

## Images and video

Use `--source` to import media with a block, or `--asset` to reuse a registered original. Coordinates for arrows and other annotations are fractions of image width and height.

To compare two local screenshots in the `evidence` section of an existing report, run these commands.

```sh
artifact add release-review compare --parent evidence --id changes --layout slider
artifact add release-review image --parent changes --source before.png --alt 'Original settings'
artifact add release-review image --parent changes --source after.png --alt 'Revised settings'
```

Select an image with a pointer, Enter or Space to open the viewer. Use the mouse wheel or pinch on a trackpad to zoom around the pointer. Drag or scroll with two fingers to pan. With the image area focused, use `+` and `-` to zoom and `0` to fit. Click outside the viewer, select the × icon or press Escape to return.

A `gallery` contains images with their own captions and notes. HTML offers previous and next controls. Markdown preserves the sequence.

The Annotations checkbox toggles the image overlay and stays in sync with the viewer. Descriptions remain accessible beside the enlarged image or below it on narrow screens.

Focus an annotation description to isolate its shape. Selecting the shape focuses its description.

Links to cue IDs seek to the recorded start time without starting playback.

Drag across a slider comparison or focus the divider and use the arrow keys. Links to either caption reveal the corresponding side.

Use the mouse wheel or pinch on a trackpad to zoom both images together in either comparison layout. Drag a zoomed image or scroll with two fingers to pan. Drag the divider itself to adjust the split while zoomed. With the comparison focused, use `+`, `-` and `0` to zoom in, zoom out and reset.

Select **Difference** to hide annotations and apply the browser’s difference blend mode to the slider images. Black indicates a match at the current scale. For equal pixel dimensions the exporter calculates the percentage of differing pixels once per image pair and caches the result. It compares the first frames on white, before annotations. Different resolutions or an unavailable decoder leave the visual comparison available without a percentage. Images with different aspect ratios are shown side by side.

## Code, patches and findings

Use `--input` for a file or `--input -` for stdin. For example, `git diff | artifact add release-review diff --parent evidence --input -` attaches a working tree patch. Use `--data` for arrays of comments, highlights or references. The [code review example](../examples/review/README.md) includes complete JSON objects.

The HTML highlighter recognizes common keywords, comments, strings and numbers in JS/TS, JSON, Python, shell and several C-like languages. Unknown languages remain plain text.

Code and diff blocks accept `highlights` with line and optional inclusive endLine. Use original line numbers. Diffs require side (before or after) and a path for multi-file patches.

Optional `comments` use the same line, side and path convention and a text field. Source copying and Markdown fences exclude comments.

Each file in an HTML patch can be collapsed independently. Following a line link opens the file again.

The unified patch keeps original line numbers and colors added and removed lines. Only commented, highlighted or explicitly referenced lines receive anchors. Syntax highlighting is reserved for code blocks.

Findings have a saved status (open by default, fixed, accepted or wontfix). Readers cannot change it.

Groups of at least three findings include a summary by severity and status. Filters appear for fields with multiple values in those groups. Following a link to a hidden finding clears the filters.

Evidence includes return links to its findings. Following a reference reveals hidden content, including nested details and tab panels.
