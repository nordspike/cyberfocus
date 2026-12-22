// The extension's two files are plain scripts the browser runs. Here they run against a stand-in browser.
import { expect, it, vi } from "vitest"

// The extension lives beside the panel, with the program that hands it out. Its files are read as text.
import background from "../../app/extension/background.js?raw"
import manifest from "../../app/extension/manifest.json?raw"
import panel from "../../app/extension/panel.js?raw"

const file = (name: "background.js" | "panel.js" | "manifest.json") =>
  ({ "background.js": background, "panel.js": panel, "manifest.json": manifest })[name]
const APP = "http://127.0.0.1:47800"

type Tab = { id: number; windowId: number; active: boolean; incognito?: boolean; url?: string; title?: string }
type Listener = (...args: unknown[]) => void

function browser(tabs: Tab[], brands: string[] = ["Chromium", "Brave"]) {
  const heard: Record<string, Listener[]> = {}
  const on = (name: string) => ({ addListener: (l: Listener) => (heard[name] ??= []).push(l) })
  const it = {
    tabs,
    focused: true,
    /** The window that last had the focus. */
    window: 1,
    updates: [] as [number, { url: string }][],
    reloads: [] as number[],
    alarms: [] as [string, { periodInMinutes: number }][],
    posts: [] as { url: string; headers: Record<string, string>; body: { browser: string; front: unknown; wins: number[]; tabs: unknown[] } }[],
    /** What the program answers, or an error when it is not running. */
    answer: { ok: true, close: [] as { id: number; site: string }[] } as { ok: boolean; close: { id: number; site: string }[] } | Error,
    hold: null as null | (() => void),
    fire: (name: string, ...args: unknown[]) => (heard[name] ?? []).forEach((l) => l(...args)),
  }
  const chrome = {
    tabs: {
      query: async (q: { url?: string }) => (q.url ? it.tabs.filter((t) => t.url?.startsWith(q.url!.replace("*", ""))) : it.tabs),
      update: async (id: number, to: { url: string }) => void it.updates.push([id, to]),
      reload: async (id: number) => void it.reloads.push(id),
      onUpdated: on("updated"),
      onActivated: on("activated"),
    },
    windows: { getLastFocused: async () => ({ id: it.window, focused: it.focused }), onFocusChanged: on("focus") },
    alarms: {
      get: async (name: string) => it.alarms.find((a) => a[0] === name),
      create: (name: string, how: { periodInMinutes: number }) => void it.alarms.push([name, how]),
      onAlarm: on("alarm"),
    },
    runtime: { onMessage: on("message"), onInstalled: on("installed"), onStartup: on("startup") },
  }
  const fetch = async (url: string, init: { headers: Record<string, string>; body: string }) => {
    it.posts.push({ url, headers: init.headers, body: JSON.parse(init.body) })
    if (it.hold) await new Promise<void>((go) => (it.hold = go))
    if (it.answer instanceof Error) throw it.answer
    const { ok, close } = it.answer
    return { ok, json: async () => ({ closed: close.length > 0, close }) }
  }
  new Function("chrome", "fetch", "navigator", file("background.js"))(chrome, fetch, { userAgentData: { brands: brands.map((brand) => ({ brand })) } })
  return it
}

const settle = () => new Promise((r) => setTimeout(r, 0))
const TABS: Tab[] = [
  { id: 1, windowId: 1, active: false, url: "https://www.youtube.com/watch?v=abc", title: "A video" },
  { id: 3, windowId: 2, active: true, url: "https://other.example.org/", title: "Another window" },
  { id: 2, windowId: 1, active: true, url: "https://mail.example.com/inbox/7?search=private#top", title: "Inbox (3)" },
  { id: 4, windowId: 1, active: false, url: "chrome://extensions/", title: "Extensions" },
]

it("tells the program which tabs are open and which is in front, and never what follows the question mark", async () => {
  const b = browser(TABS)
  b.fire("activated")
  await settle()
  expect(b.posts).toHaveLength(1)
  expect(b.posts[0].url).toBe(`${APP}/api/tabs`)
  expect(b.posts[0].headers["X-Deep-Focus-Api"]).toBe("1")
  expect(b.posts[0].body).toEqual({
    browser: "Brave",
    front: { host: "mail.example.com", path: "/inbox/7", title: "Inbox (3)", win: 1 },
    wins: [1, 2],
    tabs: [
      { id: 1, host: "www.youtube.com" },
      { id: 3, host: "other.example.org" },
      { id: 2, host: "mail.example.com" },
    ],
  })
  expect(JSON.stringify(b.posts[0].body)).not.toContain("private")
})

it("sends no title while a tab shows its address in the title's place: loading, or a page with none of its own", async () => {
  for (const [url, title] of [
    ["https://mail.example.com/inbox/7?search=private", "mail.example.com/inbox/7?search=private"],
    ["https://www.mail.example.com/inbox/7?search=private", "https://www.mail.example.com/inbox/7?search=private"],
    ["http://localhost:3000/x?search=private", "localhost:3000/x?search=private"],
    ["http://localhost/x?search=private", "localhost/x?search=private"],
    ["http://localhost/x?search=private", "LocalHost/x?search=private"],
    ["https://xn--mller-kva.example/pfad?search=private", "müller.example/pfad?search=private"],
    ["https://mail.example.com/a%20b?search=private", "Mail.Example.com/a b?search=private"],
  ]) {
    const b = browser([{ id: 2, windowId: 1, active: true, url, title }])
    b.fire("activated")
    await settle()
    expect(b.posts[0].body.front, title).toMatchObject({ title: "" })
    expect(JSON.stringify(b.posts[0].body), title).not.toContain("private")
  }
})

it("sends a title of the page's own, whatever its signs", async () => {
  for (const title of ["What is this? A/B tests", "nordspike/app: the client app", "mail.example.com", "/r/golang", "Q3 plan #2", "Plan v1.2 / draft"]) {
    const b = browser([{ id: 2, windowId: 1, active: true, url: "https://mail.example.com/inbox", title }])
    b.fire("activated")
    await settle()
    expect(b.posts[0].body.front).toEqual({ host: "mail.example.com", path: "/inbox", title, win: 1 })
  }
})

it("names the browser it runs in", async () => {
  for (const [brands, name] of [[["Chromium", "Microsoft Edge"], "Edge"], [["Chromium", "Opera"], "Opera"], [["Chromium", "Google Chrome"], "Chrome"], [[], "Chrome"]] as const) {
    const b = browser(TABS, [...brands])
    b.fire("alarm")
    await settle()
    expect(b.posts[0].body.browser).toBe(name)
  }
})

it("sends back the tabs the program names, and no other", async () => {
  const b = browser(TABS)
  b.answer = { ok: true, close: [{ id: 1, site: "youtube.com" }] }
  b.fire("updated", 1, { url: "https://www.youtube.com/watch?v=abc" })
  await settle()
  expect(b.updates).toEqual([[1, { url: `${APP}/closed?site=youtube.com` }]])
})

it("says nothing is in front when no window of its own has the focus", async () => {
  const b = browser(TABS)
  b.focused = false
  b.fire("focus")
  await settle()
  expect(b.posts[0].body.front).toBeNull()
  expect(b.posts[0].body.tabs).toHaveLength(3)
})

it("never tells a private window's tab as the one in front, and still lists it, so a closed site is sent back there too", async () => {
  const b = browser([
    { id: 1, windowId: 1, active: true, url: "https://mail.example.com/inbox", title: "Inbox (3)" },
    { id: 9, windowId: 5, active: true, incognito: true, url: "https://bank.example.com/accounts", title: "Accounts" },
  ])
  b.window = 5
  b.fire("focus")
  await settle()
  expect(b.posts[0].body.front).toBeNull()
  expect(b.posts[0].body.wins).toEqual([1, 5])
  expect(b.posts[0].body.tabs).toEqual([
    { id: 1, host: "mail.example.com" },
    { id: 9, host: "bank.example.com" },
  ])
  expect(JSON.stringify(b.posts[0].body)).not.toMatch(/Accounts|accounts/)
})

it("says which window the front tab is in, so the program tells one profile's word from another's", async () => {
  const b = browser(TABS)
  b.window = 2
  b.fire("focus")
  await settle()
  expect(b.posts[0].body.front).toEqual({ host: "other.example.org", path: "/", title: "Another window", win: 2 })
  expect(b.posts[0].body.wins).toEqual([1, 2])
})

it("gives a page of the browser's own no site", async () => {
  const b = browser([{ id: 4, windowId: 1, active: true, url: "chrome://extensions/", title: "Extensions" }])
  b.fire("activated")
  await settle()
  expect(b.posts[0].body).toEqual({ browser: "Brave", front: { host: "", path: "", title: "Extensions", win: 1 }, wins: [1], tabs: [] })
})

it("does nothing when the program is not running, or refuses", async () => {
  const b = browser(TABS)
  b.answer = new TypeError("Failed to fetch")
  b.fire("alarm")
  await settle()
  b.answer = { ok: false, close: [{ id: 1, site: "youtube.com" }] }
  b.fire("alarm")
  await settle()
  expect(b.posts).toHaveLength(2)
  expect(b.updates).toEqual([])
})

it("reports once at a time, and once more for what changed meanwhile", async () => {
  const b = browser(TABS)
  b.hold = () => {}
  b.fire("activated")
  await settle()
  b.fire("activated")
  b.fire("focus")
  b.fire("alarm")
  await settle()
  expect(b.posts).toHaveLength(1)
  const go = b.hold
  b.hold = null
  go()
  await settle()
  await settle()
  expect(b.posts).toHaveLength(2)
})

it("looks when the panel asks, and at a change of address or title only", async () => {
  const b = browser(TABS)
  b.fire("message", "something else")
  b.fire("updated", 2, { status: "loading" })
  await settle()
  expect(b.posts).toHaveLength(0)
  b.fire("message", "look")
  await settle()
  b.fire("updated", 2, { title: "Inbox (4)" })
  await settle()
  expect(b.posts).toHaveLength(2)
})

it("sets one alarm of half a minute, and looks at once when it is installed or the browser starts", async () => {
  const b = browser(TABS)
  b.fire("installed", { reason: "chrome_update" })
  await settle()
  b.fire("startup")
  await settle()
  expect(b.alarms).toEqual([["look", { periodInMinutes: 0.5 }]])
  expect(b.posts).toHaveLength(2)
})

it("reloads the panel's open pages when it is put in or renewed, so they learn of it, and at no other time", async () => {
  const open: Tab[] = [...TABS, { id: 7, windowId: 1, active: false, url: `${APP}/#blocking`, title: "Blocking · CYBERFOCUS" }]
  for (const [reason, reloads] of [["install", [7]], ["update", [7]], ["chrome_update", []]] as const) {
    const b = browser(open)
    b.fire("installed", { reason })
    await settle()
    expect(b.reloads).toEqual(reloads)
  }
  const b = browser(open)
  b.fire("startup")
  b.fire("alarm")
  await settle()
  expect(b.reloads).toEqual([])
})

it("marks the panel's page and passes on its one request", () => {
  const sent: unknown[] = []
  const listeners: ((e: { source: unknown; data: unknown }) => void)[] = []
  const window = { addEventListener: (_: string, l: (typeof listeners)[number]) => listeners.push(l) }
  const document = { documentElement: { dataset: {} as Record<string, string> } }
  const chrome = { runtime: { getManifest: () => ({ version: "0.1.0" }), sendMessage: vi.fn(async (m: unknown) => void sent.push(m)) } }
  new Function("chrome", "window", "document", file("panel.js"))(chrome, window, document)
  expect(document.documentElement.dataset.deepFocusExtension).toBe("0.1.0")
  listeners[0]({ source: window, data: "deep-focus:look" })
  listeners[0]({ source: window, data: "anything else" })
  listeners[0]({ source: {}, data: "deep-focus:look" })
  expect(sent).toEqual(["look"])
})

it("asks for two permissions and reaches this computer only", () => {
  const m = JSON.parse(file("manifest.json"))
  expect(m.permissions).toEqual(["tabs", "alarms"])
  expect(m.host_permissions).toEqual([`${APP}/*`])
  expect(m.content_scripts).toEqual([{ matches: [`${APP}/*`], js: ["panel.js"], run_at: "document_start" }])
  expect(file("background.js").match(/https?:\/\/[^"'`\s]+/g)).toEqual([APP])
})
