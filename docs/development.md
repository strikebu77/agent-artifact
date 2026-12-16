# Development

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
  -v "$PWD/examples:/app/examples" \
  -v "$PWD/demo:/app/demo" \
  -v "$PWD/README.md:/app/README.md" \
  agent-artifact-dev
```

Run `bun run check`, `bun test`, or `bun run build` in the shell. Rebuild the image after changing the Bun pin, dependencies, or project configuration. Browser checks require Chromium or Chrome in the environment running Bun.

## HTML rendering

[src/render/export.ts](../src/render/export.ts) selects the format, counts bytes, and writes the result. For HTML, [page.ts](../src/render/html/page.ts) assembles the standalone document and [node.ts](../src/render/html/node.ts) dispatches each document node to its renderer.

The HTML design system shares color, typography, and spacing tokens. At the default browser font size, main text uses 20px. Code blocks, diffs, captions, and metadata use 16px. Headings scale with the viewport. Exports follow the reader's light or dark preference and use the system interface and monospace fonts. [Design tokens](../src/render/html/tokens.css).

- Reuse `.block` or a `<figure>` for a panel. Use `.row` for wrapping, equal-height blocks. Rows have stable IDs and revisions. Use `artifact schema row` to discover allowed blocks. Column counts are automatic. Comparisons use the same grid. [Row styles](../src/render/html/row.css).
- Build lists with `reportList` and `listRow`. Report lists, annotations, findings, and video cues share a label column, spacing, and separators. Video adds its interaction styles. [List markup](../src/render/html/elements.ts), [list styles](../src/render/html/list.css), [video styles](../src/render/html/video/style.css).
- Use native buttons. The default button has a border. Use `data-variant="primary"` or `data-variant="accent"` for emphasis. For icon-only controls, use `.icon-button` for a square target and provide a localized `aria-label`. [Control styles](../src/render/html/controls.css).

Each interactive component keeps its `render.ts`, `client.js`, and component styles together. Use `data-*` attributes for JavaScript hooks and register the styles, scripts and localized labels for each block in the HTML page renderer. Each export includes the components used by that report. The Base64 helper streams each original once. Repeated images and videos share the embedded data. An image used for comparison or annotation keeps lossless quality throughout the HTML report. [HTML renderers](../src/render/html), [page assembly](../src/render/html/page.ts), [media embedding](../src/render/html/data-url.ts).

## Releases

The release workflow targets macOS x64 and ARM64, and Linux x64 and ARM64 with glibc or musl. The musl binaries require `libgcc` and `libstdc++` from the host, available on Alpine with `apk add libgcc libstdc++`. A `v*` tag triggers publication of the tested archives, checksums and media source bundle in GitHub Releases. The project is MIT-licensed. Bundled components retain their own licenses.
