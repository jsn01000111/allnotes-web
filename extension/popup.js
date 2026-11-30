// The toolbar popup: save the current page (or the selected text) with a note.

const $ = (id) => document.getElementById(id);
let tab = null;
let selection = "";
let kind = "page";

function setKind(k) {
  kind = k;
  $("kindPage").classList.toggle("on", k === "page");
  $("kindText").classList.toggle("on", k === "selection");
  $("noteLabel").firstChild.textContent = k === "page" ? "Note (optional)" : "Selected text";
  $("note").value = k === "selection" ? selection : "";
  $("note").placeholder = k === "page" ? "Why are you saving this?" : "";
}

async function refreshStatus() {
  const s = await chrome.runtime.sendMessage({ type: "status" });
  $("pending").textContent = s.pending
    ? `${s.pending} ${s.pending === 1 ? "clip is" : "clips are"} waiting for All Notes to open.`
    : "";
  $("instant").checked = s.instant;
  $("appUrl").value = s.appUrl;
  return s;
}

async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  $("title").value = tab?.title || "";
  $("url").textContent = tab?.url || "";
  // Read the highlighted text on the page (not possible on chrome:// pages; that's fine).
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => String(getSelection()).slice(0, 20000),
    });
    selection = (res?.result || "").trim();
  } catch {
    selection = "";
  }
  $("kindText").disabled = !selection;
  setKind(selection ? "selection" : "page");
  await refreshStatus();
  $("title").focus();
}

$("kindPage").onclick = () => setKind("page");
$("kindText").onclick = () => selection && setKind("selection");

$("save").onclick = async () => {
  if (!tab?.url || !/^https?:|^file:/.test(tab.url)) {
    $("url").textContent = "This page can't be saved (browser pages are protected).";
    return;
  }
  const title = $("title").value.trim();
  const note = $("note").value.trim();
  const clip = kind === "page"
    ? { kind: "page", url: tab.url, title, text: note }
    : { kind: "selection", url: tab.url, title, text: note };
  await chrome.runtime.sendMessage({ type: "addClip", clip });
  const s = await refreshStatus();
  $("form").hidden = true;
  $("saved").hidden = false;
  $("savedHow").textContent = s.instant
    ? (kind === "page" ? "Saved as a Link note." : "Saved as a Text note.")
    : "It will be added the next time you open All Notes.";
  setTimeout(() => window.close(), 1300);
};

$("open").onclick = async () => {
  const { appUrl } = await chrome.runtime.sendMessage({ type: "status" });
  const [existing] = await chrome.tabs.query({ url: appUrl + "*" });
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
    chrome.runtime.sendMessage({ type: "deliverNow" });
  } else {
    await chrome.tabs.create({ url: appUrl });
  }
  window.close();
};

$("settingsBtn").onclick = () => ($("settings").hidden = !$("settings").hidden);
$("instant").onchange = (e) => chrome.storage.local.set({ instant: e.target.checked });
$("appUrl").onchange = (e) => {
  let v = e.target.value.trim();
  if (v && !v.endsWith("/")) v += "/";
  chrome.storage.local.set({ appUrl: v || "https://jsn01000111.github.io/allnotes-web/" });
};
$("allowImages").onclick = async () => {
  const ok = await chrome.permissions.request({ origins: ["<all_urls>"] });
  $("allowImages").textContent = ok ? "✅ Images allowed" : "Not allowed";
};
chrome.permissions.contains({ origins: ["<all_urls>"] }).then((ok) => {
  if (ok) $("allowImages").textContent = "✅ Images allowed";
});

init();
