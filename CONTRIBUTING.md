# Fixing Deep Focus

For a second person working on the code. Using the app needs none of this: see "On an
employee's PC (Windows)" in the README.

## The rule

1. Make a branch from `deep-focus-music`. Never push to `deep-focus-music` itself.
2. Change one thing. Write or change a test for it first, in the same folder as the code.
3. Run the checks below until they pass.
4. Open a pull request into `deep-focus-music`. Say what was wrong, what you changed, and what
   you did not test.
5. Sam reviews, merges and releases. A release is signed with a key that exists on his Mac
   only, so nobody else can publish one. Your installed copy updates itself after his release.

## What you need (once)

- Git, and the GitHub CLI signed in to an account with access to this repo.
- Node 22 or newer.
- Go 1.27. Tell the build where it is: `GO=<path to go>`.
- On Windows, run the commands in Git Bash (it comes with Git for Windows).

## Check a change

    cd panel
    npm install          # about 300 MB, once
    npm run check        # lint, types, every panel test, the build, two size ceilings
    cd ../app
    go vet . && go test .

A change to the panel needs `npm run check`. A change to the program (`app/`) needs both.

## Try your change without touching your own Deep Focus

Your installed copy keeps your record, notes and settings. A copy you build runs beside it on
its own port with its own folder, and never reads or writes yours:

    cd panel && npm run build && cp dist/index.html ../app/panel.html
    cd ../app && go run ./icon && go build -o ../DeepFocus-dev.exe .
    ../DeepFocus-dev.exe -serve -port 47900 -data ../dev-data

It opens at http://127.0.0.1:47900/. Stop it with Ctrl+C. Delete `DeepFocus-dev.exe` and
`dev-data` when done; do not commit them.

On Windows a running copy points the computer's proxy script at itself (the gate). While your
development copy runs it does that too; your installed copy takes the setting back within half
a minute of the development copy stopping. If sites behave oddly afterwards, restart the
browser.

These Windows steps were written on a Mac and not yet run on a PC. If one fails, that is the
first thing to fix: say which step and what it printed.

## Where things are

- `app/`: the program (Go, no dependencies). One file per part: `gate.go` closes sites,
  `record.go` writes the record, `checkin.go` asks every half hour, `task.go` talks to the CRM.
  Files ending `_windows.go` are the Windows half of a part.
- `panel/src/`: the screens (React). One folder per screen.
- `README.md`: what every part does and what was never seen on a PC.

## Never

- No keys, tokens or passwords in the code, in a test, or in a pull request.
- No new dependency in `app/`. Ask before adding one to `panel/`.
- Nothing that records more than the README says is recorded.

## When the app misbehaves and you do not want to fix it

Settings (key 7), "Save diagnostics", and send the file to Sam with one line on what you
did and what you saw.
