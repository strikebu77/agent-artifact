# Export timing with a warm cache

[Offline preview](artifact.html) · [Batch operations](apply.json)

The commands below build the benchmark summary. To time an export yourself, [set up the demo](../../README.md#runnable-examples) first. The timing command in the preview uses that artifact as its input.

```text
section  Sixth run
  row  metrics
    metric  Cached export
    metric  Time budget
section  Measurements
  chart  Export duration
  table  observations
section  Method
  properties  environment
  details  Command
    code  example
```

Run from the repository root with a fresh artifact ID.

```sh
artifact create benchmark --title "Export timing with a warm cache"
artifact apply benchmark --input examples/benchmark/apply.json
artifact validate benchmark
artifact export benchmark --format html
artifact export benchmark --format md
```
