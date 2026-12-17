# agent-artifact

Build a code review, bug report or visual comparison with individual CLI commands. Export one offline HTML file for a browser with JavaScript enabled, or a Markdown directory with relative assets.

Put the release’s `bin/` directory on `PATH` to use `artifact` and the bundled media tools. See [development](docs/development.md) to build from source.

## First review

Run these commands with an unused artifact ID. The finding links directly to the line under review.

```sh
artifact create size-review --title 'Export size review'
artifact add size-review section --id evidence --title 'Attachment limit'
printf '%s\n' 'const bytes = html.length;' |
  artifact add size-review code --id count --parent evidence --language ts --input -
artifact add size-review findings --id issues --parent evidence
artifact add size-review finding --parent issues --title 'Count UTF-8 bytes' \
  --description 'String length can underestimate the exported file size.' \
  --severity high --recommendation 'Use the UTF-8 byte length.' \
  --data '{"references":[{"target":"count","line":1}]}'
artifact validate size-review
artifact export size-review --format html
artifact export size-review --format md
```

By default, the report lives in `.artifacts/size-review/` at the Git root or in the current directory outside Git. Exports return the absolute output path and byte count. Use `--out` for a custom destination and `--max-size` for a byte limit.

## Working with the CLI

- Use `artifact add --help` to choose a block. Run `artifact add image --help` for its flags, parents and children, or `artifact schema image` for its JSON fields.
- Put content under a named section. Use flags for individual fields, `--data` for structured properties and `--input` for a file or stdin. Add a screenshot with `--source capture.png`.
- Use `artifact outline size-review` or `artifact get size-review --id count` to read the current node revision. Pass it to `update`, `move` or `remove` with `--if-revision`.
- Read the JSON result of each command. On failure check `error.code` and `error.message`. Exit code 3 means the revision changed. Read the affected node again before retrying.
- Set `create --lang ru` for Russian labels. The default language is English.

See the [CLI reference](docs/cli.md) for storage, validation and edits, and the [block guide](docs/blocks.md) for screenshots, patches, findings and charts.

## Runnable examples

Open the [offline demo](demo/artifact.html) to explore every block in one Russian-language review. To rebuild it, copy the [manifest](demo/artifact.json) and `demo/assets/` into a fresh `.artifacts/demo/` under the default storage settings. Run `artifact export demo --format html`.

Each example includes a document tree, JSON data and commands for both exports. Run them from the repository root.

- [Code review with a patch and linked findings](examples/review/README.md)
- [Bug report with a side-by-side screenshot comparison](examples/bug-report/README.md)
- [Benchmark with a warm cache](examples/benchmark/README.md)
- [Offline export checklist](examples/implementation/README.md)
- [Research with citations](examples/research/README.md)
- [Choosing a report format](examples/decision/README.md)

[MIT license](LICENSE)
