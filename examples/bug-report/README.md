# Export progress appears stalled

[Offline preview](artifact.html) · [Batch operations](apply.json)

```text
section  Reproduction
  timeline  log
    event  Click Download
    event  The percentage changes slowly
    event  The result becomes available
  gallery  Export screens
    image  old
    image  new
      annotation  download
section  Acceptance criteria
  text  result
```

Run from the repository root with a fresh artifact ID.

```sh
artifact create bug-report --title "Export progress appears stalled"
artifact apply bug-report --input examples/bug-report/apply.json
artifact validate bug-report
artifact export bug-report --format html
artifact export bug-report --format md
```
