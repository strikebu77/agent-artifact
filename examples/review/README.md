# Review of the export size check

[Offline preview](artifact.html)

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
artifact add review section --id review --title 'Review findings'
artifact add review findings --id issues --parent review
artifact add review section --id change --title 'Patch and test case'
artifact add review diff --id patch --parent change --data "$(cat examples/review/patch.json)"
artifact add review code --id sample --parent change --data "$(cat examples/review/sample.json)"
artifact add review finding --id bytes --parent issues --data "$(cat examples/review/bytes.json)"
artifact add review finding --id boundary --parent issues --data "$(cat examples/review/boundary.json)"
artifact validate review
artifact export review --format html
artifact export review --format md
```
