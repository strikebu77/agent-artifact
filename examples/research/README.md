# Sharing an offline report

[Offline preview](artifact.html)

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
artifact update research --id root --if-revision 1 --field sources --value-json "$(cat examples/research/root.json)"
artifact add research section --id question --title 'What gets lost during handoff?' --description 'A fictional usability study illustrating citation links.'
artifact add research quote --id response --parent question --text 'I sent the document but forgot the images folder.' --data '{"author":"Participant 2","citations":["interview"]}'
artifact add research section --id results --title Implications
artifact add research text --id summary --parent results --text 'The recipient could read the text, but the illustrations were missing.' --data '{"citations":["observation"]}'
artifact add research callout --id proposal --parent results --title 'Proposed test' --text 'Ask a new participant to share the same report as **one offline file**.' --kind tip --data '{"citations":["interview","observation"]}'
artifact validate research
artifact export research --format html
artifact export research --format md
```
