import type { Answer, Ask, Day, Open, Rule, Status, System, CheckSet } from "@/api/program"
import type { Note } from "@/notes/useNotebook"
import type { TaskList } from "@/tasks/Tasks"

const EXE = "C:\\Users\\Alex\\AppData\\Local\\CYBERFOCUS\\app\\DeepFocus-0a1b2c3d4e5f.exe"

/** The overview of an installed copy on Windows where every part works. */
export const SYSTEM: System = {
  build: "0a1b2c3d4e5f",
  built: new Date(2026, 11, 8, 9).getTime() / 1000,
  os: "windows",
  started: new Date(2026, 11, 8, 8, 30).getTime(),
  port: 47800,
  exe: EXE,
  dir: "C:\\Users\\Alex\\AppData\\Local\\CYBERFOCUS",
  installed: true,
  login: { can: true, on: true, path: EXE, here: true, error: "" },
  update: { can: true, why: "", repo: "nordspike/cyberfocus", token: false, checked: 0, said: "", newest: false },
  front: { app: "Cursor", title: "main.go", idle: 42, error: "" },
  record: { days: 14, bytes: 2_202_009, first: "2026-11-25", last: "2026-12-08" },
  notes: [],
}

export const RULE: Rule = { v: 1, sites: ["youtube.com", "twitch.tv", "hltv.org"], apps: [], from: "", to: "" }

/** A day of the record with nothing in it, for tests to fill. */
export function emptyDay(day: string, over: Partial<Day> = {}): Day {
  return { day, len: 86_400, secs: {}, apps: [], sites: [], strip: "x".repeat(1440), gaps: [], long: { from: 0, to: 0 }, ...over }
}

const site = (text: string) =>
  text
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "")

type Book = { status: Status; notes: Note[]; deleted: Note[]; pics: Record<string, { type: string; data: string }>; unreadNotes: number; writes: number }
const GONE = "That note is not there any more. It may have been deleted in another window."

/** The notebook's routes, answered the way the program answers them. Each write is a millisecond after the one before. */
function notebook(it: Book, path: string, body: unknown): Answer {
  const ok = (data: unknown): Answer => ({ ok: true, status: 200, data })
  const no = (status: number, error: string): Answer => ({ ok: false, status, data: { error } })
  const b = (body ?? {}) as { id?: string; text?: string; data?: string }
  if (path === "/api/notes" && body === undefined) {
    return ok({ notes: [...it.notes].sort((x, y) => y.changed - x.changed).map((n) => ({ ...n })), unread: it.unreadNotes })
  }
  if (path === "/api/notes") {
    const at = it.status.now + ++it.writes
    let note = it.notes.find((n) => n.id === b.id)
    if (b.id && !note) return no(404, GONE)
    if ((b.text ?? "").length > 200_000) return no(413, "A note holds about 200,000 letters. Put the rest in a second note.")
    if (!note) it.notes.push((note = { id: `n${it.writes}`, text: "", made: at, changed: at }))
    note.text = b.text ?? ""
    note.changed = at
    return ok({ note: { ...note } })
  }
  if (path === "/api/notes/delete" || path === "/api/notes/restore") {
    const [from, to] = path.endsWith("delete") ? [it.notes, it.deleted] : [it.deleted, it.notes]
    const i = from.findIndex((n) => n.id === b.id)
    if (i < 0) return no(404, "That note is not there any more.")
    to.push(...from.splice(i, 1))
    return ok({ note: { ...to[to.length - 1] } })
  }
  if (path === "/api/notes/pic") {
    const name = `${String(Object.keys(it.pics).length + 1).padStart(32, "0")}.png`
    it.pics[name] = { type: "image/png", data: b.data ?? "" }
    return ok({ name })
  }
  const pic = it.pics[path.split("?name=")[1] ?? ""]
  return pic ? ok(pic) : no(404, "That picture is not on this computer.")
}

/**
 * The program, stood in for: it keeps a state and answers the panel's routes the way the real one does.
 * `calls` is what the panel asked. `refuse` makes the next change be refused with that sentence.
 */
export function fakeProgram(over: Partial<Status> = {}, days: Day[] = []) {
  const calls: { path: string; body?: unknown; leaving?: boolean }[] = []
  const it = {
    calls,
    days,
    down: false,
    refuse: null as string | null,
    /** The record's files cannot be read, so a week is refused; or the request for a week fails on its way. */
    unread: "" as "" | "refused" | "thrown",
    system: SYSTEM,
    open: { at: 0, windows: [], programs: 0, error: "" } as Open,
    /** The notebook: what is kept, what was set aside by a delete, and the pictures by name. */
    notes: [] as Note[],
    deleted: [] as Note[],
    pics: {} as Record<string, { type: string; data: string }>,
    unreadNotes: 0,
    writes: 0,
    /** How long the notebook takes to answer, in ms. */
    wait: 0,
    /** The copy of the panel's state the program keeps: null until a page sends one. */
    kept: null as unknown,
    /** The CRM as the program holds it: every task its key sees. No key until one is sent. */
    crm: { on: false, who: "", tasks: [], people: [], at: 0, said: "", home: "crm.example.com" } as TaskList,
    /** The check-in: its settings, and the pictures kept, by day and time. */
    check: { v: 1, on: true, every: 30, show: "window", shots: true, keep: 14 } as CheckSet,
    shots: {} as Record<string, string[]>,
    /** The programs that run now, as the picker names them; the ones asked to close by "Close these now". */
    running: [] as { name: string; label: string; listed: boolean }[],
    closedNow: 0,
    /** Each task's text in the CRM, by id, and the tasks ticked done there. */
    bodies: {} as Record<string, string>,
    done: [] as string[],
    status: {
      now: 0,
      closed: false,
      until: 0,
      why: "",
      goal: "",
      rule: RULE,
      ruleDamaged: false,
      record: { on: false, paused: 0, fail: false },
      private: [],
      heard: {},
      os: "darwin",
      extDir: "/Users/me/Library/Application Support/Deep Focus/extension",
      build: "0a1b2c3d4e5f",
      who: "",
      fresh: false,
      ...over,
    } as Status,
    /** The changes the panel sent to one route, oldest first. */
    sent: (path: string) => calls.filter((c) => c.path === path && c.body !== undefined).map((c) => c.body),
    ask: (async (path, body, leaving): Promise<Answer> => {
      calls.push(leaving ? { path, body, leaving } : { path, body })
      if (it.down) throw new TypeError("Failed to fetch")
      const s = it.status
      if (path === "/api/state") {
        if (body !== undefined) it.kept = (body as { state: unknown }).state
        return { ok: true, status: 200, data: body === undefined ? { state: it.kept } : { kept: true } }
      }
      if (body !== undefined && it.refuse) {
        const error = it.refuse
        it.refuse = null
        return { ok: false, status: 409, data: { error } }
      }
      if (path === "/api/tasks") {
        const b = (body ?? {}) as { key?: string; who?: string }
        if (b.key !== undefined) it.crm = { ...it.crm, on: b.key !== "", who: b.key === "" ? "" : it.crm.who }
        if (b.who) it.crm = { ...it.crm, who: b.who }
        const c = it.crm
        // The program gives the chosen person's tasks, and nothing without a key.
        const tasks = c.tasks.filter((t) => c.on && !it.done.includes(t.id) && (!c.who || c.who === "all" || t.who === c.who))
        return { ok: true, status: 200, data: { ...c, tasks, people: c.on ? c.people : [], at: c.on ? c.at : 0 } }
      }
      if (path === "/api/task") {
        // One task, the way the program gives it: read from the CRM, changed there, read again.
        const b = body as { id: string; tick?: { line: number; was: string; on: boolean }; done?: boolean; note?: string }
        const t = it.crm.tasks.find((x) => x.id === b.id)
        if (!t) return { ok: false, status: 502, data: { error: "The CRM answered 404." } }
        const lines = (it.bodies[b.id] ?? "").split("\n")
        if (b.tick) {
          if (lines[b.tick.line] !== b.tick.was)
            return { ok: false, status: 409, data: { error: "The task changed in the CRM meanwhile, so nothing was ticked. It is shown anew." } }
          lines[b.tick.line] = b.tick.was.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)(?:\[[ xX]\]\s+)?/, `$1[${b.tick.on ? "x" : " "}] `)
          it.bodies[b.id] = lines.join("\n")
        }
        if (b.done !== undefined) it.done = b.done ? [...it.done, b.id] : it.done.filter((id) => id !== b.id)
        if (b.note !== undefined) {
          const [above, below] = (it.bodies[b.id] ?? "").split("\n## Notes\n\n")
          it.bodies[b.id] = `${above}\n## Notes\n\n**8 Dec 2026 10:00 · Alex**\n\n${b.note}${below ? `\n\n${below}` : ""}`
        }
        const mine = t.who !== "" && t.who === it.crm.who
        return { ok: true, status: 200, data: { ...t, done: it.done.includes(b.id), mine, body: it.bodies[b.id] ?? "" } }
      }
      if (path.startsWith("/api/record/days")) {
        if (it.unread === "thrown") throw new TypeError("Failed to fetch")
        if (it.unread) return { ok: false, status: 400, data: { error: "open record/2026-12-07.jsonl: permission denied" } }
        const q = new URLSearchParams(path.split("?")[1])
        const from = q.get("from") ?? ""
        const to = q.get("to") ?? ""
        // Every date asked for gets its day, as the program gives it: an empty one where nothing was recorded.
        const out: Day[] = []
        for (const d = new Date(`${from}T12:00:00`); out.length < 31; d.setDate(d.getDate() + 1)) {
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
          if (key > to) break
          out.push(it.days.find((x) => x.day === key) ?? emptyDay(key))
        }
        return { ok: true, status: 200, data: { days: out } }
      }
      if (path === "/api/checkin") {
        const b = (body ?? {}) as { text?: string; skip?: boolean; clear?: boolean; told?: boolean; set?: CheckSet }
        if (b.set) it.check = b.set
        if (b.told) it.status = { ...s, shotsKept: false }
        if (b.clear) it.shots = {}
        if (b.text !== undefined || b.skip) it.status = { ...s, checkin: undefined }
        const count = Object.values(it.shots).flat().length
        return { ok: true, status: 200, data: { set: it.check, shots: { count, bytes: count * 204_800 } } }
      }
      if (path.startsWith("/api/shots")) return { ok: true, status: 200, data: { shots: it.shots[path.split("day=")[1]] ?? [] } }
      if (path.startsWith("/api/shot?")) return { ok: true, status: 200, data: { type: "image/jpeg", data: "QUJD" } }
      if (path === "/api/open") return { ok: true, status: 200, data: it.open }
      if (path === "/api/running") {
        const listed = it.running.map((a) => ({ ...a, listed: s.rule.apps.some((x) => x.toLowerCase() === a.name.toLowerCase()) }))
        if (body === undefined) return { ok: true, status: 200, data: { apps: listed } }
        it.closedNow += 1
        return { ok: true, status: 200, data: { asked: listed.filter((a) => a.listed).length, apps: listed } }
      }
      if (path.startsWith("/api/notes")) {
        if (it.wait) await new Promise((done) => setTimeout(done, it.wait))
        return notebook(it, path, body)
      }
      if (path === "/api/system" || path === "/api/login" || path === "/api/update") {
        const sys = it.system
        const b = (body ?? {}) as { on?: boolean; token?: string; check?: boolean }
        if (path === "/api/login") it.system = { ...sys, login: { ...sys.login, on: b.on === true, path: b.on ? sys.exe : "", here: b.on === true } }
        if (b.token !== undefined) it.system = { ...sys, update: { ...sys.update, token: b.token !== "" } }
        if (b.check) it.system = { ...sys, update: { ...sys.update, checked: s.now, said: "This is the newest release.", newest: true } }
        return { ok: true, status: 200, data: it.system }
      }
      if (path === "/api/team/ack" && s.team) it.status = { ...s, team: { ...s.team, acked: true } }
      if (path === "/api/who") it.status = { ...s, who: (body as { name: string }).name, fresh: false }
      if (path === "/api/focus") {
        const f = body as { until: number; goal: string }
        // A block's end only moves later.
        const until = Math.max(f.until, s.why === "block" ? s.until : 0)
        it.status = { ...s, closed: until > 0, until, why: until > 0 ? "block" : "", goal: f.until > 0 ? f.goal : "" }
      }
      if (path === "/api/rule") {
        const r = body as Rule
        const sites = [...new Set(r.sites.map(site).filter((x) => x.includes(".")))]
        const apps = [...new Set(r.apps.map((a) => a.trim()).filter(Boolean))]
        it.status = { ...s, rule: { v: 1, sites, apps, from: r.from, to: r.to } }
      }
      if (path === "/api/record/state") {
        const r = body as { on?: boolean; pause?: number; resume?: boolean }
        const record = { ...s.record }
        if (r.on !== undefined) record.on = r.on
        if (r.pause) record.paused = s.now + r.pause * 60_000
        if (r.resume) record.paused = 0
        it.status = { ...s, record }
      }
      return { ok: true, status: 200, data: it.status }
    }) as Ask,
  }
  return it
}
