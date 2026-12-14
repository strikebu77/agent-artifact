# Sharing an offline report

[Offline preview](artifact.html) · [Batch operations](apply.json)

```text
section  What gets lost during handoff?
  quote  response
section  Implications
  text  summary
  callout  Proposed test
```

Run from the repository root with a fresh artifact ID.

```sh
artifact create research --title "Sharing an offline report"
artifact apply research --input examples/research/apply.json
artifact validate research
artifact export research --format html
artifact export research --format md
```
