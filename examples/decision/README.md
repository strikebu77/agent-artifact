# Choosing a report format

[Offline preview](artifact.html) · [Batch operations](apply.json)

```text
section  Decision
  callout  Send HTML to reviewers
section  Trade-offs
  table  comparison
section  Attachment budget
  chart  Optimized assets
```

Run from the repository root with a fresh artifact ID.

```sh
artifact create decision --title "Choosing a report format"
artifact apply decision --input examples/decision/apply.json
artifact validate decision
artifact export decision --format html
artifact export decision --format md
```
