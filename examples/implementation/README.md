# Checking an offline export

[Offline preview](artifact.html) · [Batch operations](apply.json)

```text
section  Build and verify
  steps  instructions
    step  Validate the input
      code  validate
    step  Choose the output format
      tabs  format
        tab  HTML
          code  cmd-html
        tab  Markdown
          code  cmd-md
section  Acceptance
  checklist  checks
    check  valid
    check  offline
```

Run from the repository root with a fresh artifact ID.

```sh
artifact create implementation --title "Checking an offline export"
artifact apply implementation --input examples/implementation/apply.json
artifact validate implementation
artifact export implementation --format html
artifact export implementation --format md
```
