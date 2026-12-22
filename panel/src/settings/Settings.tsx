import { ImageDown, RefreshCw, Save } from "lucide-react"
import { useState } from "react"
import type { FormEvent, ReactNode } from "react"

import { SILENT, SYSTEMS, useAsked } from "@/api/program"
import type { Ask, Open, Program, System } from "@/api/program"
import { Button } from "@/components/ui/button"
import { CheckinSettings } from "@/checkin/Checkin"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import type { SaveFile } from "@/lib/file"
import type { Wallpaper } from "@/lib/wallpaper"
import { clockAt, dayKey, plural, pluralOrNo, shortDay, since, stamp } from "@/lib/time"
import { Absent, Page } from "@/shell/Page"
import type { Sound } from "@/shell/useSound"

import { Setup } from "./Setup"

const H2 = "text-lg font-semibold"
const QUIET = "text-sm text-muted-foreground"
const ALERT = "rounded-lg border border-foreground px-4 py-3"
const PATH = "font-mono text-sm break-all select-all"
const FIELD = "h-10 max-w-xs text-base md:text-base"

function size(bytes: number): string {
  if (bytes < 1024) return plural(bytes, "byte")
  if (bytes < 1_048_576) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1_048_576).toFixed(1)} MB`
}

/** One row of the overview: its name, and what holds. */
function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-1 border-b py-2 wide:grid-cols-[10rem_minmax(0,1fr)]">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="grid min-w-0 gap-2">{children}</dd>
    </div>
  )
}

type Props = {
  program: Program
  ask: Ask | null
  extension: string | null
  own: boolean
  now: number
  save: SaveFile
  wallpaper: Wallpaper
  sound: Sound
  onSound: (s: Sound) => void
  /** A block starts as the app opens. */
  auto: boolean
  onAuto: (on: boolean) => void
}

/** The control panel: which copy runs where, whether every part works, what is open now, and the few switches there are. */
export function Settings({ program, ask, extension, own, now, save, wallpaper, sound, onSound, auto, onAuto }: Props) {
  const { status, reach, send } = program
  const system = useAsked<System>(ask, "/api/system")
  const open = useAsked<Open>(ask, "/api/open")
  // What the program said when it did not make the last change.
  const [said, setSaid] = useState("")
  const [token, setToken] = useState("")
  const [name, setName] = useState<string | null>(null)
  const s = system.data
  if (!status || reach === "down" || !s) {
    return (
      <Page title="Settings">
        <Absent reach={reach === "up" ? "wait" : reach} what="overview" />
      </Page>
    )
  }
  const o = open.data
  const mac = s.os === "darwin"
  const { record, rule, heard } = status
  const u = s.update
  // When the program last asked for a release: the time, and the day with it when that was not today.
  const asked = (ms: number) => (dayKey(ms) === dayKey(now) ? `Asked at ${clockAt(ms)}.` : `Asked ${stamp(ms)}.`)
  // This screen in its own pixels, the size a wallpaper has to have.
  const wide = Math.round(window.screen.width * window.devicePixelRatio)
  const high = Math.round(window.screen.height * window.devicePixelRatio)

  // A change to the program itself: it answers with the overview as it now is.
  const change = async (path: string, body: unknown) => {
    if (!ask) return
    try {
      const a = await ask(path, body)
      if (a.ok) system.take(a.data as System)
      const error = (a.data as { error?: unknown } | null)?.error
      setSaid(a.ok ? "" : typeof error === "string" ? error : "CyberFocus could not do that.")
    } catch {
      setSaid(SILENT)
    }
  }
  const keepToken = (e: FormEvent) => {
    e.preventDefault()
    const text = token.trim()
    if (!text) return
    setToken("")
    void change("/api/update", { token: text })
  }
  const keepName = (e: FormEvent) => {
    e.preventDefault()
    if (name === null) return
    void send("/api/who", { name: name.trim() }).then((out) => {
      setSaid(typeof out === "string" ? out : "")
      if (typeof out !== "string") setName(null)
    })
  }
  const look = () => {
    system.again()
    open.again()
    program.refresh()
  }

  const heardFrom = Object.entries(heard).map(([browser, at]) => `${browser} ${since(status.now - at)} ago`)
  const disk = s.record.days
    ? `${plural(s.record.days, "day")} on disk, ${size(s.record.bytes)}, from ${shortDay(s.record.first).split(" ").slice(1).join(" ")}.`
    : "Nothing is on disk."
  const recorded = record.fail
    ? "On, but the last line could not be written."
    : !record.on
      ? "Off."
      : record.paused > now
        ? `Paused until ${clockAt(record.paused)}.`
        : "On."
  return (
    <Page
      title="Settings"
      aside={
        <Button variant="outline" size="lg" onClick={look}>
          <RefreshCw />
          Look again
        </Button>
      }
    >
      {said && (
        <p role="alert" className={ALERT}>
          {said}
        </p>
      )}
      <Setup program={program} ask={ask} />
      <section aria-labelledby="h-computer">
        <h2 id="h-computer" className={H2}>
          This computer
        </h2>
        <dl>
          <Row name="Name">
            <form onSubmit={keepName} className="flex flex-wrap gap-2">
              <Input
                aria-label="Name"
                value={name ?? status.who}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                autoComplete="off"
                className={FIELD}
              />
              <Button type="submit" variant="outline" size="lg" disabled={name === null || name.trim() === status.who}>
                Keep
              </Button>
            </form>
          </Row>
          <Row name="System">{SYSTEMS[s.os] ?? s.os}</Row>
          <Row name="Version">
            <span>
              {s.build}
              {s.built > 0 && `, built ${stamp(s.built * 1000)}`}
            </span>
            {/* Whether this is the newest, said outright: the Updates row below holds the how. */}
            <span>
              {!u.can ? (
                "This copy does not update itself."
              ) : !u.token ? (
                "Whether it is the newest cannot be asked yet: no update token."
              ) : u.newest ? (
                <>
                  <strong className="font-semibold">Up to date.</strong> {asked(u.checked)}
                </>
              ) : !u.checked ? (
                "Not asked yet. Check now asks."
              ) : u.said.startsWith("Updated") ? (
                "A newer version is taking over."
              ) : (
                `Not known to be the newest. ${u.said}`
              )}
            </span>
          </Row>
          <Row name="Running since">
            {stamp(s.started)}, at 127.0.0.1:{s.port}
          </Row>
          <Row name="Program file">
            <span className={PATH}>{s.exe}</span>
            <span className={QUIET}>{s.installed ? "In its own place: the download can be deleted." : "Where it was put."}</span>
          </Row>
          <Row name="Data folder">
            <span className={PATH}>{s.dir}</span>
          </Row>
          <Row name="Wallpaper">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span>
                Black, with Nordspike's N in the middle, in this screen's size: {wide} × {high}.
              </span>
              <Button
                variant="outline"
                size="lg"
                onClick={() =>
                  wallpaper(wide, high).then(
                    () => setSaid(""),
                    () => setSaid("The wallpaper could not be made in this browser.")
                  )
                }
              >
                <ImageDown />
                Save wallpaper
              </Button>
            </div>
          </Row>
        </dl>
      </section>
      <section aria-labelledby="h-parts">
        <h2 id="h-parts" className={H2}>
          Parts
        </h2>
        <dl>
          <Row name="Extension">
            {extension
              ? `In this browser, version ${extension}.`
              : own
                ? "In the browsers that have it: this window needs none."
                : "Not in this browser, so no site is closed here. Blocking shows how to add it."}
            {heardFrom.length > 0 ? ` Heard from ${heardFrom.join(", ")}.` : extension || own ? " Not heard from yet." : ""}
          </Row>
          <Row name="Front app">
            {s.front.error
              ? `Cannot be read: ${s.front.error}`
              : s.front.app
                ? [s.front.app, s.front.title, `last key or move ${since(s.front.idle * 1000)} ago`].filter(Boolean).join(" · ")
                : "Nothing is in front: the lock screen, or the bare desktop."}
          </Row>
          <Row name="Record">
            {recorded} {record.fail ? "" : disk}
          </Row>
          <Row name="Closing">
            {status.closed
              ? `Closed until ${clockAt(status.until)}, ${status.why === "block" ? "for the block" : "by the daily hours"}.`
              : `Nothing is closed now. ${pluralOrNo(rule.sites.length, "site")} and ${pluralOrNo(rule.apps.length, "app")} are on the list.`}
          </Row>
          <Row name="Block's end">
            <label className="flex items-center gap-3">
              <Checkbox data-motion="toggle" aria-label="Chime at a block's end" checked={sound.on} onCheckedChange={(on) => onSound({ ...sound, on: on === true })} />
              <span>A chime and a glow when a block is done{sound.on ? "." : ": the glow alone now."}</span>
            </label>
            {sound.on && (
              <label className="flex flex-wrap items-center gap-3">
                <span aria-hidden="true">Volume</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.1}
                  value={sound.volume}
                  onChange={(e) => onSound({ ...sound, volume: Number(e.target.value) })}
                  aria-label="Volume"
                  className="h-8 w-48 accent-foreground"
                />
              </label>
            )}
          </Row>
          <Row name="On opening">
            <label className="flex items-center gap-3">
              <Checkbox data-motion="toggle" aria-label="Start a block when CyberFocus opens" checked={auto} onCheckedChange={(on) => onAuto(on === true)} />
              <span>{auto ? "A block starts each time CyberFocus opens, on your first open line." : "Off. A block starts when you start it."}</span>
            </label>
          </Row>
          <Row name="Start at login">
            {s.login.can ? (
              <label className="flex items-center gap-3">
                <Checkbox
                  data-motion="toggle"
                  aria-label="Start at login"
                  checked={s.login.on}
                  onCheckedChange={(on) => void change("/api/login", { on: on === true })}
                />
                <span className="min-w-0 break-words">
                  {!s.login.on
                    ? "Off. CyberFocus starts when you open it."
                    : s.login.here
                      ? "CyberFocus opens when you sign in."
                      : `It starts another copy: ${s.login.path}. Switch it off and on to point it here.`}
                </span>
              </label>
            ) : (
              "Not there for this copy."
            )}
            {s.login.error && <span>It could not be read: {s.login.error}</span>}
          </Row>
          <Row name="Updates">
            {u.can ? (
              <>
                <span>
                  From {u.repo}. {u.token ? "A token is kept." : "No token yet, so nothing is asked."}
                  {u.said && ` ${u.said} ${asked(u.checked)}`}
                </span>
                <form onSubmit={keepToken} className="flex flex-wrap gap-2">
                  <Input
                    type="password"
                    aria-label="Update token"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder={u.token ? "Paste another token" : "Paste the read-only token"}
                    autoComplete="off"
                    className={FIELD}
                  />
                  <Button type="submit" variant="outline" size="lg" disabled={!token.trim()}>
                    Keep
                  </Button>
                  {u.token && (
                    <Button type="button" variant="outline" size="lg" onClick={() => void change("/api/update", { check: true })}>
                      <RefreshCw />
                      Check now
                    </Button>
                  )}
                </form>
              </>
            ) : (
              u.why || "This copy takes no updates."
            )}
          </Row>
        </dl>
      </section>
      {ask && <CheckinSettings ask={ask} os={status.os} now={now} Row={Row} />}
      <section aria-labelledby="h-open" className="grid gap-2">
        <h2 id="h-open" className={H2}>
          Open now
        </h2>
        {o && (
          <>
            <p className={QUIET}>
              {mac ? `${plural(o.windows.length, "app")} open` : plural(o.windows.length, "window")}, {plural(o.programs, "program")}{" "}
              running. Looked at {clockAt(o.at)}.{" "}
              {mac
                ? "A Mac gives the open apps without their windows' titles."
                : record.on && record.paused <= now
                  ? "A browser's titles and a private app's are left out."
                  : "Titles are read only while the record runs."}
            </p>
            {o.error && (
              <p role="alert" className={ALERT}>
                The look did not go through: {o.error}
              </p>
            )}
            <ul className="grid gap-x-8 wide:grid-cols-2">
              {o.windows.map((w, i) => (
                <li key={i} className="flex gap-3 border-b py-1">
                  <span className="w-36 shrink-0 truncate font-semibold">{w.app}</span>
                  {w.title && <span className="truncate text-muted-foreground">{w.title}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section aria-labelledby="h-notes" className="grid gap-2">
        <h2 id="h-notes" className={H2}>
          Noted by the program
        </h2>
        {s.notes.length === 0 && <p className={QUIET}>Nothing since it started.</p>}
        <ul>
          {[...s.notes].reverse().map((n, i) => (
            <li key={i} className="flex gap-3 border-b py-1">
              <span className="w-12 shrink-0 text-muted-foreground">{clockAt(n.at)}</span>
              <span className="min-w-0 break-words">{n.what}</span>
            </li>
          ))}
        </ul>
      </section>
      <p>
        <Button
          variant="outline"
          size="lg"
          onClick={() =>
            save(
              `cyberfocus-diagnostics-${dayKey(now)}.json`,
              JSON.stringify({ made: now, system: s, open: o, status, extension, agent: navigator.userAgent }, null, 2)
            )
          }
        >
          <Save />
          Save diagnostics
        </Button>
      </p>
      <p className={QUIET}>The diagnostics file holds this page and nothing else: no token, no record. Send it when a part does not work.</p>
    </Page>
  )
}
