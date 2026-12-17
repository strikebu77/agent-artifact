# Export progress appears stalled

```text
section  Reproduction
  list  log
    item  Click Download
    item  The percentage changes slowly
    item  The result becomes available
  compare  Export screens
    image  old
    image  new
      annotation  download
section  Acceptance criteria
  text  result
```

Run from the repository root with a fresh artifact ID.

```sh
artifact create bug-report --title "Export progress appears stalled"
artifact import bug-report demo/assets/3d73c0e93305d0fb340ead7078fc1c7ea45ff8a3eaa8b82f6a4da0b343bba0a7 --id first
artifact import bug-report demo/assets/987ab3766b0bc1c670be9c15a207145269e8d101e23ab93461b8c75aa34ff8ee --id second
artifact add bug-report section --id case --title Reproduction --description 'Example based on the simulated export interface in this repository.'
artifact add bug-report list --id log --parent case --ordered
artifact add bug-report item --id start --parent log --text '**00:01.450** Click Download.'
artifact add bug-report item --id wait --parent log --text '**00:03.400** The percentage changes slowly. There is no indication of which file is being processed.'
artifact add bug-report item --id finish --parent log --text '**00:06.500** The result becomes available.'
artifact add bug-report compare --id screens --parent case --title 'Export screens' --layout side-by-side
artifact add bug-report image --id old --parent screens --asset first --alt 'Original export screen' --caption 'Previous workflow'
artifact add bug-report image --id new --parent screens --asset second --alt 'HTML download control' --caption 'Revised workflow'
artifact add bug-report annotation --id download --parent new --data "$(cat examples/bug-report/download.json)"
artifact add bug-report section --id fix --title 'Acceptance criteria'
artifact add bug-report text --id result --parent fix --text 'After selecting [Download](#node:download), the current stage stays visible until export completes.'
artifact validate bug-report
artifact export bug-report --format html
artifact export bug-report --format md
```
