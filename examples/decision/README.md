# Choosing a report format

[Offline preview](artifact.html)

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
artifact add decision section --id choice --title Decision
artifact add decision callout --id conclusion --parent choice --kind note --title 'Send HTML to reviewers' --text 'Send one file when the recipient needs embedded video. Keep Markdown alongside the repository for text edits.'
artifact add decision section --id alternatives --title Trade-offs
artifact add decision table --id comparison --parent alternatives --data "$(cat examples/decision/comparison.json)"
artifact add decision section --id constraint --title 'Attachment budget'
artifact add decision chart --id share --parent constraint --data "$(cat examples/decision/share.json)"
artifact validate decision
artifact export decision --format html
artifact export decision --format md
```
