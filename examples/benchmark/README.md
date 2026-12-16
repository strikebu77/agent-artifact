# Export timing with a warm cache

[Offline preview](artifact.html)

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
artifact add benchmark section --id summary --title 'Sixth run' --description 'Illustrative timings for the same report.'
artifact add benchmark row --id metrics --parent summary
artifact add benchmark metric --id time --parent metrics --title 'Cached export' --data '{"value":2,"baseline":5.8,"unit":"s","decimals":1}'
artifact add benchmark metric --id budget --parent metrics --title 'Time budget' --data '{"value":3,"unit":"s"}'
artifact add benchmark section --id measurements --title Measurements
artifact add benchmark chart --id timings --parent measurements --data "$(cat examples/benchmark/timings.json)"
artifact add benchmark table --id observations --parent measurements --data "$(cat examples/benchmark/observations.json)"
artifact add benchmark section --id method --title Method
artifact add benchmark properties --id environment --parent method --data "$(cat examples/benchmark/environment.json)"
artifact add benchmark details --id commands --parent method --title Command
artifact add benchmark code --id example --parent commands --language sh --data '{"source":"time artifact export demo --format html"}'
artifact validate benchmark
artifact export benchmark --format html
artifact export benchmark --format md
```
