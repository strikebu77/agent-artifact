# Export timing with a warm cache

[Offline preview](report.html) · [Batch operations](apply.json)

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
