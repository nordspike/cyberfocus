# CYBERFOCUS

**Block the noise. Own your week.**

A local-first focus app for macOS and Windows. During a block it closes the sites on
your list, keeps a full-screen break, records where the hours went, and writes a
Sunday report. Notes, music and tasks live in the same panel. No account. No cloud.
No telemetry.

Source open under AGPL-3.0. Prebuilt install **€8.88 once**, yours for life.

Product page: **https://nordspike.com/cyberfocus**
Restore a purchase: **https://nordspike.com/cyberfocus/restore**
Creator links: **https://nordspike.com/cyberfocus/affiliates**

---

## Install (2 steps)

**1. Get the install (€8.88 once)**
Open https://nordspike.com/cyberfocus and pay €8.88. Stripe sends you to the download
page. Press the one install button; it detects macOS or Windows and picks the right build.

**2. Open it**
- **macOS**: unzip, drag `CyberFocus.app` to Applications, open it. The browser
  extension is installed from the app's Settings screen.
- **Windows**: unzip, run `CyberFocus.exe`. It starts with Windows and opens its panel.

The panel is also at `http://127.0.0.1:47800/` while the app runs.

First run: open **Settings** to turn on start at login and check for updates, then
open **Blocking** and add the first sites. Press the big button on **Today** to start
a 50 minute block.

### Updates

In the app: **Settings → Updates → Check now**. Updates come from the public GitHub
Releases page (the app checks the latest release and swaps the binary). No account,
no email, no background service. Builds are unsigned for now and the app says so.

---

## What is in it

Eight screens, one local panel, white on black:

| Screen | What it does |
|---|---|
| **Today** | The block, the full-screen break, three lines for the day |
| **Week** | Where the time went, hourly rows, the saved Sunday report |
| **Blocking** | The site and app list; the gate that closes them |
| **Music** | YouTube links per block type |
| **Notes** | What is worth keeping; pictures paste in |
| **Tasks** | Open tasks from your own CRM (read only) |
| **Settings** | Start at login, updates, diagnostics, which copy runs |
| **Guide** | The manual inside the app |

**How blocking works:** macOS uses the browser extension plus the app. Windows uses
a local proxy gate that closes the sites in every browser (no admin needed). The
lock is soft by design: quit the app or switch the extension off and everything
opens. A harder guard comes later.

## Your data

Block list, hourly record, notes and settings stay on your machine:

- macOS: `~/Library/Application Support/Deep Focus` (path kept for existing installs)
- Windows: `%LocalAppData%\Deep Focus`

Music comes from YouTube and tasks come from the CRM you point it at. Nothing goes
to NordSpike. See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).

## Build from source

Requirements: Go 1.27+ (stdlib only), Node 20+ for the panel.

```bash
cd panel && npm ci && npm run build   # builds panel/dist/index.html
cp panel/dist/index.html app/panel.html
cd ../app && go run ./icon && go test ./... && go build -o cyberfocus .
```

Release artifacts (CI or local): `sh scripts/build_release.sh v1.0.0` builds
`darwin-arm64`, `darwin-amd64`, `windows-amd64` zips plus `SHA256SUMS` in `dist/`.

## Licence and price

- **Source: AGPL-3.0.** Read it, audit it, modify it, build it yourself.
- **Prebuilt install: €8.88 once.** One payment, no subscription, every update included.
- **Commercial licence** (for teams that cannot use AGPL): `hello@nordspike.com`.

## Status

Used daily on Windows and macOS by the authors. Issues and pull requests welcome.
Planned: Pro extras, signed builds, a harder guard. Not here yet: cloud sync and
team reports.

---

*CYBERFOCUS was previously called Deep Focus. v0.1.1 shows CYBERFOCUS in the app window; the local data folder keeps the old
name so existing data is not lost.*
