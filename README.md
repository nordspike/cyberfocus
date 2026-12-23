# CYBERFOCUS

**Write one thing. Lock it. Your distractions close until the time you set.**

A focus app for macOS and Windows. **€8.88 once**, every update included. No account. No cloud.

[Get CyberFocus](https://nordspike.com/cyberfocus) · [Try a block in the browser](https://nordspike.com/cyberfocus#try)

![The Today screen in CyberFocus](preview/today.webp)

## Start in 3 steps

1. **Buy and download** at https://nordspike.com/cyberfocus (card or Apple Pay). The
   download page picks your system. Bought before? https://nordspike.com/cyberfocus/restore
2. **Open it.** macOS: unzip, drag `CyberFocus.app` to Applications, right-click it, Open
   (the build is unsigned). Windows: unzip, run `CyberFocus.exe` (More info, then Run anyway).
3. **Press Enter through the tour.** Its last Enter starts your first 60 minute block.

## What it does

- **One thing, written down.** Write the step. Pick 25, 50 or 90 minutes. Start.
- **A lock you choose.** Leave it off and End stops the block. Turn it on and quitting the
  app or restarting the computer opens nothing. The way out is a sentence you type and a
  five minute wait. Four hours is the longest lock, and it can be taken back in its first minute.
- **Closes the list.** 43 sites are on the list when you install it, with ready packs for
  video, social, news, games and shopping. Listed apps are asked to quit.
- **Works in your browser.** macOS: Brave, Chrome, Edge, Vivaldi, Opera and Safari.
  Windows: every browser through a local proxy gate.
- **Counts the week.** Active time, time in blocks, idle time, hours by app and site, and
  a streak. Save the week as a report.
- **Stays yours.** No account and no server of ours. The record is a folder on your
  computer, and recording is off until you switch it on.

![The block screen: a cube filling, 18 minutes left and the current step](preview/block.webp)

![A site closed during a block: You are on a CyberFocus mission](preview/mission.webp)

![The Week screen: active time, time in blocks, and hours by app and site](preview/week.webp)

## Blocking, by system

- **Windows:** the app gives Windows a local proxy script (`proxy.pac`). Only listed sites
  go through the app. No admin rights. If the app stops outside a locked block, the script
  fails open on purpose.
- **macOS:** the app asks each browser to close listed tabs through Apple Events, after you
  press Connect and your Mac asks once. Firefox cannot be asked, so it is closed whole
  during a block, or you load the extension that comes with the app.
- **The limit:** it asks for no administrator, so an administrator can take it apart. It is
  built against the impulse of the next minute, not against you with an hour to spare.

## Your data

Block list, hourly record, notes and settings stay on your machine:

- macOS: `~/Library/Application Support/Deep Focus` (path kept for existing installs)
- Windows: `%LocalAppData%\Deep Focus`

Music plays from YouTube. Tasks come from the CRM you point it at. Nothing goes to
NordSpike. See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).

## What is in this repository

This repository holds the source of **version 0.2.0**, the first public version, under
AGPL-3.0. The app on sale is **0.5.0** and adds the locked block, the streak, Safari and
Chromium browsers over Apple Events, shared setups, playlists and pinned notes. The source
of newer versions is not public.

Build 0.2.0 from source (Go 1.27+ stdlib only, Node 20+ for the panel):

```bash
cd panel && npm ci && npm run build
cp panel/dist/index.html app/panel.html
cd ../app && go run ./icon && go test ./... && go build -o cyberfocus .
```

## Licence and price

- **This source (v0.2.0): AGPL-3.0.** Use it, audit it, modify it, self-host it.
- **Current prebuilt app (v0.5.0): €8.88 once** at https://nordspike.com/cyberfocus. No
  subscription. Every new version comes from the same download page.
- **Commercial licence** for teams that cannot use AGPL: `info@nordspike.com`.

## Status

Used daily on macOS and Windows by the authors. Issues and pull requests welcome.

Not here yet: signed builds, cloud sync, team reports, Linux.

---

*CyberFocus was previously called Deep Focus. The app's local data folder keeps the old
name so existing data is not lost.*
