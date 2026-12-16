# Export progress appears stalled

[Offline preview](artifact.html)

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
artifact import bug-report demo/assets/3d73c0e93305d0fb340ead7078fc1c7ea45ff8a3eaa8b82f6a4da0b343bba0a7 --id first
artifact import bug-report demo/assets/987ab3766b0bc1c670be9c15a207145269e8d101e23ab93461b8c75aa34ff8ee --id second
artifact add bug-report section --id case --title Reproduction --description 'Example based on the simulated export interface in this repository.'
artifact add bug-report timeline --id log --parent case
artifact add bug-report event --id start --parent log --title 'Click Download' --data '{"time":"00:01.450"}'
artifact add bug-report event --id wait --parent log --title 'The percentage changes slowly' --description 'There is no indication of which file is being processed.' --data '{"time":"00:03.400"}'
artifact add bug-report event --id finish --parent log --title 'The result becomes available' --data '{"time":"00:06.500"}'
artifact add bug-report gallery --id screens --parent case --title 'Export screens'
artifact add bug-report image --id old --parent screens --asset first --alt 'Original export screen' --caption 'Previous workflow'
artifact add bug-report image --id new --parent screens --asset second --alt 'HTML download control' --caption 'Revised workflow'
artifact add bug-report annotation --id download --parent new --data "$(cat examples/bug-report/download.json)"
artifact add bug-report section --id fix --title 'Acceptance criteria'
artifact add bug-report text --id result --parent fix --text 'After selecting [Download](#node:download), the current stage stays visible until export completes.'
artifact validate bug-report
artifact export bug-report --format html
artifact export bug-report --format md
```
