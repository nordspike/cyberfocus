// CYBERFOCUS, the extension. It decides nothing: it tells the program on this computer which tabs are open
// and which one is in front, and sends back to the "closed" page the tabs the program names.
// Nothing goes anywhere but 127.0.0.1, and the text after "?" in an address never leaves the browser.

const APP = "http://127.0.0.1:47800"

function browserName() {
  const brands = (navigator.userAgentData?.brands ?? []).map((b) => b.brand)
  for (const [brand, name] of [["Brave", "Brave"], ["Microsoft Edge", "Edge"], ["Opera", "Opera"]]) {
    if (brands.includes(brand)) return name
  }
  return "Chrome"
}

/** The site and the path of a web address, or null for a page of the browser's own. */
function parts(url) {
  try {
    const u = new URL(url)
    return u.protocol === "http:" || u.protocol === "https:" ? { host: u.hostname, path: u.pathname } : null
  } catch {
    return null
  }
}

/**
 * A tab that is loading, and a page with no title of its own, show the address where the title goes,
 * with the text after "?": that is no title, and it is not told.
 */
function titleOf(tab, host) {
  const title = tab.title ?? ""
  const t = title.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]{0,9}:\/\//, "")
  const i = t.search(/[/?#]/)
  if (i <= 0) return title
  const first = t.slice(0, i)
  const address = first === host || (!/\s/.test(first) && (/:\d+$/.test(first) || first.includes(".")))
  return address ? "" : title
}

let busy = false
let again = false

async function report() {
  // One report at a time; a change that comes meanwhile is told right after.
  if (busy) {
    again = true
    return
  }
  busy = true
  try {
    const tabs = await chrome.tabs.query({})
    const win = await chrome.windows.getLastFocused().catch(() => null)
    // No focused window: another app is in front, or a private window this extension does not see.
    // A private window it is let into is never told as the one in front either: its tabs are only listed below.
    const inFront = win?.focused ? tabs.find((t) => t.active && t.windowId === win.id && !t.incognito) : null
    const at = inFront && parts(inFront.url)
    const body = {
      browser: browserName(),
      front: inFront ? { host: "", path: "", ...at, title: titleOf(inFront, at?.host ?? ""), win: inFront.windowId } : null,
      // This profile's own windows: the program tells its word from another profile's by them.
      wins: [...new Set(tabs.map((t) => t.windowId))],
      tabs: tabs.flatMap((t) => {
        const at = parts(t.url)
        return at ? [{ id: t.id, host: at.host }] : []
      }),
    }
    const res = await fetch(APP + "/api/tabs", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Deep-Focus-Api": "1" },
      body: JSON.stringify(body),
    })
    if (!res.ok) return
    const out = await res.json()
    for (const tab of out.close ?? []) {
      chrome.tabs.update(tab.id, { url: APP + "/closed?site=" + encodeURIComponent(tab.site) }).catch(() => {})
    }
  } catch {
    // CYBERFOCUS is not running on this computer: nothing is closed and nothing is told.
  } finally {
    busy = false
    if (again) {
      again = false
      report()
    }
  }
}

chrome.tabs.onUpdated.addListener((_id, change) => {
  if (change.url || change.title) report()
})
chrome.tabs.onActivated.addListener(() => report())
chrome.windows.onFocusChanged.addListener(() => report())
chrome.alarms.onAlarm.addListener(() => report())
// The panel asks for a look the moment a block starts, so open tabs on closed sites go at once.
chrome.runtime.onMessage.addListener((message) => {
  if (message === "look") report()
})

// A look every half minute keeps the program hearing from this browser, and catches what no event told.
async function setUp() {
  if (!(await chrome.alarms.get("look"))) chrome.alarms.create("look", { periodInMinutes: 0.5 })
  report()
}
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  setUp()
  // A panel page open before this extension was put in has not heard of it: reloaded, it has.
  if (reason !== "install" && reason !== "update") return
  for (const tab of await chrome.tabs.query({ url: APP + "/*" })) chrome.tabs.reload(tab.id).catch(() => {})
})
chrome.runtime.onStartup.addListener(setUp)
