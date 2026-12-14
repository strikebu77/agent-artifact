# Review of the export size check

[Offline preview](artifact.html) · [Batch operations](apply.json)

```text
section  Review findings
  findings  issues
    finding  Count encoded bytes
    finding  Test the exact limit
section  Patch and test case
  diff  patch
  code  sample
```

Run from the repository root with a fresh artifact ID.

```sh
artifact create review --title "Review of the export size check"
artifact apply review --input examples/review/apply.json
artifact validate review
artifact export review --format html
artifact export review --format md
```
