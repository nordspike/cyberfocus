# Security

## What Deep Focus is

A local desktop program (Windows + macOS) that runs a web panel on `127.0.0.1:47800` only.
There is no Deep Focus server. No account is required. No telemetry is sent.

## Watch the packets

```bash
# only loopback may listen on the panel port
lsof -iTCP:47800 -sTCP:LISTEN          # must show 127.0.0.1 only
curl -s http://127.0.0.1:47800/ | head # the panel is served locally
```

The app contacts the network only for (a) the optional update check (GitHub Releases) and
(b) the task system you explicitly configure. Nothing else leaves the machine.

## Reporting a vulnerability

Email **security@nordspike.com** (PGP key on request). We acknowledge within 72 hours and aim to fix
critical issues within 14 days. Please do not open a public issue for a vulnerability before a fix.

## Scope

- the Go program in `app/`
- the React panel in `panel/`
- the browser extension in `app/extension/`
- the local HTTP API on `127.0.0.1:47800`

## Design rules we hold ourselves to

1. **Localhost only.** The panel binds to loopback; it is never exposed to a network.
2. **No telemetry.** No analytics, no crash reporting, no identifiers.
3. **Data stays in the user's own folder** (`~/Library/Application Support/Deep Focus`,
   `%LocalAppData%\Deep Focus`) and is readable only by that OS user.
4. **Keys are kept locally.** Any third-party key (e.g. a task-system key) stays in the data folder,
   is never returned to the UI, and is sent only to the configured endpoint.
5. **Updates are signed.** An installed copy only accepts a release signed by Nordspike.
6. **No secrets in the repository.** Tests and fixtures use dummy values.

## Threat model (short)

- **Other users on the same machine** — protected by OS user permissions; use separate OS accounts.
- **A malicious web page** — cannot call the local API without the local origin (CORS is not open).
- **A compromised update channel** — mitigated by signature verification (Ed25519).
- **The paid sync service (optional, future)** — zero-knowledge: data is encrypted on the device,
  the server stores opaque blobs and cannot read activity, notes or tasks.

## Out of scope

- An attacker with your OS account and disk access (full-disk encryption is your line of defence).
- Third-party websites you visit.
