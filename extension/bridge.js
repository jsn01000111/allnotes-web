// Runs on the All Notes web page. Passes waiting clips from the extension to the page,
// and tells the extension which ones the page saved.

(() => {
  if (!document.documentElement) return;
  const origin = location.origin;
  let busy = false;

  async function flush() {
    if (busy || document.documentElement.dataset.allnotesReady !== "1") return;
    busy = true;
    try {
      const res = await chrome.runtime.sendMessage({ type: "getClips" });
      if (res?.clips?.length) window.postMessage({ type: "allnotes-ext-clips", clips: res.clips }, origin);
    } catch (e) {
      // Extension was reloaded; nothing to do.
    } finally {
      busy = false;
    }
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== origin || !e.data) return;
    if (e.data.type === "allnotes-app-ready") flush();
    if (e.data.type === "allnotes-notes-index") {
      chrome.runtime.sendMessage({ type: "notesIndex", notes: e.data.notes || [] }).catch(() => {});
    }
    if (e.data.type === "allnotes-ext-ack") {
      chrome.runtime.sendMessage({ type: "ack", ids: e.data.ids || [] }).catch(() => {});
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "deliver") flush();
  });

  // Tell the page the clipper is installed (so it can show it in Help).
  document.documentElement.dataset.allnotesClipper = "1";
  window.postMessage({ type: "allnotes-ext-hello" }, origin); // the page replies with its note titles
  flush();
})();
