// Runs on the CYBERFOCUS panel only. It tells the page this browser has the extension,
// and passes on the page's one request: look at the tabs now.
document.documentElement.dataset.deepFocusExtension = chrome.runtime.getManifest().version
window.addEventListener("message", (event) => {
  if (event.source === window && event.data === "deep-focus:look") chrome.runtime.sendMessage("look").catch(() => {})
})
