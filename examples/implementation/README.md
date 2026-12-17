# Checking an offline export

```text
section  Build and verify
  steps  instructions
    step  Validate the input
      code  validate
    step  Choose the output format
      code  cmd-html
      code  cmd-md
section  Acceptance
  checklist  checks
    check  valid
    check  offline
```

Run from the repository root with a fresh artifact ID.

```sh
artifact create implementation --title "Checking an offline export"
artifact add implementation section --id workflow --title 'Build and verify'
artifact add implementation steps --id instructions --parent workflow
artifact add implementation step --id check --parent instructions --title 'Validate the input' --description 'Resolve missing references before export.'
artifact add implementation code --id validate --parent check --data "$(cat examples/implementation/validate.json)"
artifact add implementation step --id publish --parent instructions --title 'Choose the output format'
artifact add implementation code --id cmd-html --parent publish --title HTML --language sh --data '{"source":"artifact export implementation --format html"}'
artifact add implementation code --id cmd-md --parent publish --title Markdown --language sh --data '{"source":"artifact export implementation --format md"}'
artifact add implementation section --id acceptance --title Acceptance
artifact add implementation checklist --id checks --parent acceptance
artifact add implementation check --id valid --parent checks --text 'All internal links resolve.' --done
artifact add implementation check --id offline --parent checks --text 'The report opens on a second device without network access.'
artifact validate implementation
artifact export implementation --format html
artifact export implementation --format md
```
