# CYBERFOCUS

**Open it. A focus block starts. Your distractions close.**

For macOS and Windows. **€8.88 once**, every update included. No account, no cloud.

## Start in 3 steps

1. **Buy and download** at https://nordspike.com/cyberfocus (card or Apple Pay). The
   download page picks your system. Bought before? https://nordspike.com/cyberfocus/restore
2. **Open it.** macOS: unzip, drag `CyberFocus.app` to Applications, right-click it, Open
   (the build is unsigned). Windows: unzip, run `CyberFocus.exe`.
3. **Press Enter four times.** A short tour lights up the screen; its last Enter starts
   your first 60 minute block.

From then on a block starts each time CyberFocus opens. Settings, On opening, turns that off.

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

**Updates:** Settings, Updates, Check now. Builds are unsigned for now and the app says so.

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

- **Source: AGPL-3.0.** Use it, audit it, modify it, self-host it.
- **Prebuilt app: €8.88 once** at https://nordspike.com/cyberfocus. No subscription,
  every update included. The source stays public, so you can build it yourself.
- **Commercial licence** (for teams that cannot use AGPL): `info@nordspike.com`.

## Status

Used daily on Windows and macOS by the authors. Issues and pull requests welcome.
Planned: Pro extras, signed builds, a harder guard. Not here yet: cloud sync and
team reports.

---

*CyberFocus was previously called Deep Focus. The app's local data folder keeps the
old name so existing data is not lost.*
