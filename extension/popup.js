// The toolbar popup: save the current page, the selected text or the full article, plus the Pro tools.

import { GUMROAD_ORIGIN } from "./license.js";
import { areaPicker, articleToNote, extractArticle } from "./page-tools.js";

const $ = (id) => document.getElementById(id);
const TYPE_ICONS = {
  TEXT: "📝", CHECKLIST: "☑️", CODE: "💻", LINK: "🔗", IMAGE: "🖼️", VIDEO: "🎬", AUDIO: "🎵", FILE: "📎",
  FINANCE: "🏦", COOKING: "🍲", EXPENSES: "🧾", REMINDER: "⏰",
};

let tab = null;
let selection = "";
let kind = "page";
let article = null;
let status = {};

const canClip = () => !!tab?.url && /^https?:|^file:/.test(tab.url);

function showError(msg) {
  $("formError").textContent = msg || "";
  $("formError").hidden = !msg;
}

function setKind(k) {
  if (k === "article" && !status.pro) return showPro();
  kind = k;
  $("kindPage").classList.toggle("on", k === "page");
  $("kindText").classList.toggle("on", k === "selection");
  $("kindArticle").classList.toggle("on", k === "article");
  $("noteLabel").firstChild.textContent = k === "selection" ? "Selected text" : "Note (optional)";
  $("note").value = k === "selection" ? selection : "";
  $("note").placeholder = k === "selection" ? "" : "Why are you saving this?";
  $("articleInfo").hidden = k !== "article";
  if (k === "article") readArticle();
}

// ---------------- full article (Pro) ----------------

async function readArticle() {
  if (article || !canClip()) {
    $("articleInfo").textContent = article ? articleSummary() : "This page can't be read.";
    return;
  }
  $("articleInfo").textContent = "Reading the article…";
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractArticle });
    article = res?.result;
    if (article?.title && !$("title").dataset.edited) $("title").value = article.title;
  } catch {
    article = null;
  }
  $("articleInfo").textContent = articleSummary();
}

function articleSummary() {
  if (!article?.blocks?.length) return "Couldn't find an article on this page.";
  const words = article.blocks.reduce((n, b) => n + b.text.split(/\s+/).length, 0);
  return `📰 ${article.blocks.length} parts · about ${words.toLocaleString()} words, ${Math.max(1, Math.round(words / 230))} min read. Saved as a Text note.`;
}

// ---------------- status, notes list and Pro ----------------

async function refreshStatus() {
  status = await chrome.runtime.sendMessage({ type: "status" });
  $("pending").textContent = status.pending
    ? `${status.pending} ${status.pending === 1 ? "clip is" : "clips are"} waiting for All Notes to open.`
    : "";
  $("instant").checked = status.instant;
  $("appUrl").value = status.appUrl;
  $("proBadge").hidden = !status.pro;
  document.body.classList.toggle("pro", !!status.pro);
  // Until Pro is on sale, keep the window simple: no Pro buttons at all.
  document.body.classList.toggle("noPro", !status.pro && !status.proForSale);
  renderLicenseBox();
  return status;
}

function fillTargets() {
  const sel = $("target");
  const keep = sel.value;
  sel.length = 1;
  for (const n of status.notesIndex || []) {
    const o = document.createElement("option");
    o.value = n.id;
    o.textContent = `${TYPE_ICONS[n.type] || "📄"} ${n.title || "Untitled"}`;
    sel.append(o);
  }
  if (!(status.notesIndex || []).length) {
    const o = document.createElement("option");
    o.disabled = true;
    o.textContent = "Open All Notes once to list your notes here";
    sel.append(o);
  }
  sel.value = keep;
}

function renderLicenseBox() {
  const box = $("licenseBox");
  const lic = status.license;
  if (status.personal) {
    box.innerHTML = `<b>⭐ Full version (personal build)</b><div class="muted small">Every Pro feature is on. Not for sharing.</div>`;
  } else if (lic?.active) {
    box.innerHTML = `<b>⭐ Pro is active</b><div class="muted small">${lic.email ? escapeHtml(lic.email) + " · " : ""}key ${escapeHtml(lic.key)}</div>
      <button id="removeLicense" class="link">Remove license from this computer</button>`;
    $("removeLicense").onclick = async () => {
      if (!confirm("Remove the Pro license from this browser? You can activate it again with the same key.")) return;
      await chrome.runtime.sendMessage({ type: "removeLicense" });
      await refreshStatus();
    };
  } else {
    box.innerHTML = `${lic?.problem ? `<div class="error small">Pro was turned off: ${escapeHtml(lic.problem)}</div>` : ""}
      <button id="getPro" class="proOnly">⭐ Get Pro</button>`;
    $("getPro").onclick = showPro;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function showPro() {
  $("form").hidden = true;
  $("proPanel").hidden = false;
  $("proSoon").hidden = status.proForSale;
  $("buy").hidden = !status.proForSale || !status.buyUrl;
  $("buy").textContent = status.priceLabel ? `Buy Pro · ${status.priceLabel}` : "Buy Pro";
  $("activate").disabled = !status.proForSale;
  $("licenseKey").disabled = !status.proForSale;
}

function hidePro() {
  $("proPanel").hidden = true;
  $("form").hidden = false;
}

$("proBack").onclick = hidePro;
$("buy").onclick = () => { chrome.tabs.create({ url: status.buyUrl }); window.close(); };
$("activate").onclick = async () => {
  const key = $("licenseKey").value.trim();
  if (!key) { $("proMsg").textContent = "Paste the license key from your Gumroad receipt."; return; }
  // Chrome asks once whether the clipper may contact Gumroad to check the key.
  const allowed = await chrome.permissions.request({ origins: [GUMROAD_ORIGIN] }).catch(() => false);
  if (!allowed) { $("proMsg").textContent = "The clipper needs to contact Gumroad once to check your key."; return; }
  $("activate").disabled = true;
  $("proMsg").textContent = "Checking your key…";
  const res = await chrome.runtime.sendMessage({ type: "activate", key });
  $("activate").disabled = false;
  if (res?.ok) {
    $("proMsg").textContent = "⭐ Pro is on. Thank you!";
    await refreshStatus();
    setTimeout(hidePro, 900);
  } else {
    $("proMsg").textContent = res?.error || "Couldn't activate.";
  }
};

// ---------------- saving ----------------

function needPro() {
  if (status.pro) return false;
  showPro();
  return true;
}

function targetId() {
  return $("target").value || null;
}

async function sendClip(clip, how) {
  showError("");
  const res = await chrome.runtime.sendMessage({ type: "addClip", clip });
  if (res?.error === "pro") return showPro();
  if (res?.error) return showError(res.error);
  await refreshStatus();
  $("form").hidden = true;
  $("saved").hidden = false;
  $("savedHow").textContent = status.instant ? how : "It will be added the next time you open All Notes.";
  setTimeout(() => window.close(), 1300);
}

$("save").onclick = async () => {
  if (!canClip()) {
    $("url").textContent = "This page can't be saved (browser pages are protected).";
    return;
  }
  const title = $("title").value.trim();
  const note = $("note").value.trim();
  const target = targetId();
  if (target && needPro()) return;
  const into = target ? "Added to your note." : null;
  if (kind === "article") {
    if (!article?.blocks?.length) return showError("Couldn't find an article on this page.");
    const { text, spans } = articleToNote(article, tab.url, note);
    return sendClip({ kind: "article", url: tab.url, title: title || article.title, text, spans, targetId: target }, into || "Saved as a Text note.");
  }
  const clip = kind === "page"
    ? { kind: "page", url: tab.url, title, text: note, targetId: target }
    : { kind: "selection", url: tab.url, title, text: note, targetId: target };
  await sendClip(clip, into || (kind === "page" ? "Saved as a Link note." : "Saved as a Text note."));
};

$("saveTabs").onclick = async () => {
  if (needPro()) return;
  // Must be asked right away (Chrome only allows it straight after a click).
  const ok = await chrome.permissions.request({ permissions: ["tabs"] }).catch(() => false);
  if (!ok) return showError("Chrome needs permission to read your open tabs' titles and addresses.");
  const tabs = (await chrome.tabs.query({ currentWindow: true })).filter((t) => /^https?:/.test(t.url || ""));
  if (!tabs.length) return showError("No web pages are open in this window.");
  const when = new Date().toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  const title = `${tabs.length} tabs · ${when}`;
  await sendClip(
    { kind: "tabs", title, url: "", links: tabs.map((t) => ({ url: t.url, title: t.title || "" })), text: $("note").value.trim(), targetId: targetId() },
    targetId() ? `Added ${tabs.length} links to your note.` : `Saved ${tabs.length} tabs as a Link note.`,
  );
};

$("shot").onclick = () => {
  if (needPro()) return;
  if (!canClip()) return showError("Chrome doesn't allow screenshots of this page.");
  $("shotMenu").hidden = !$("shotMenu").hidden;
};

$("shotVisible").onclick = async () => {
  const res = await chrome.runtime.sendMessage({
    type: "screenshot", windowId: tab.windowId, page: { url: tab.url, title: tab.title }, targetId: targetId(),
  });
  if (res?.error === "pro") return showPro();
  if (res?.error) return showError(res.error);
  await refreshStatus();
  $("form").hidden = true;
  $("saved").hidden = false;
  $("savedHow").textContent = targetId() ? "Screenshot added to your note." : "Screenshot saved as an Image note.";
  setTimeout(() => window.close(), 1300);
};

$("shotArea").onclick = async () => {
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: areaPicker, args: [targetId()] });
    window.close();
  } catch {
    showError("Chrome doesn't allow selecting an area on this page.");
  }
};

// ---------------- footer ----------------

$("open").onclick = async () => {
  await chrome.runtime.sendMessage({ type: "openApp" });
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

$("kindPage").onclick = () => setKind("page");
$("kindText").onclick = () => selection && setKind("selection");
$("kindArticle").onclick = () => setKind("article");
$("title").oninput = () => ($("title").dataset.edited = "1");
$("target").onchange = () => { if ($("target").value && needPro()) $("target").value = ""; };

async function init() {
  const testTab = new URLSearchParams(location.search).get("tab"); // only used by automated tests
  [tab] = testTab ? [await chrome.tabs.get(+testTab)] : await chrome.tabs.query({ active: true, currentWindow: true });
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
  await refreshStatus();
  fillTargets();
  $("kindText").disabled = !selection;
  setKind(selection ? "selection" : "page");
  $("title").focus();
  // Opened from the right-click menu for something that needs a click here first.
  const params = new URLSearchParams(location.search);
  if (params.get("pro") === "1" && !status.pro) showPro();
  if (params.get("do") === "tabs") {
    $("saveTabs").classList.add("highlight");
    showError("Click “Save all tabs” once so Chrome can let the clipper read your tabs. After that the right-click menu does it directly.");
  }
}

init();
