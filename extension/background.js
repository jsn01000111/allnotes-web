// All Notes Clipper — background worker.
// Clips wait in a queue (chrome.storage) until the All Notes web app confirms it saved them,
// so nothing is lost even if All Notes isn't open.

import { activate, getLicense, isPro, recheck, removeLicense } from "./license.js";
import { BUY_URL, GUMROAD_PRODUCT_ID, PERSONAL_FULL, PRICE_LABEL } from "./config.js";
import { areaPicker, articleToNote, extractArticle } from "./page-tools.js";

const DEFAULT_APP_URL = "https://jsn01000111.github.io/allnotes-web/";
/** Clips only Pro can make: all tabs, full article, screenshots, and adding to an existing note. */
const PRO_KINDS = new Set(["tabs", "article", "screenshot"]);
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

async function settings() {
  const s = await chrome.storage.local.get({ appUrl: DEFAULT_APP_URL, instant: true });
  if (!s.appUrl.endsWith("/")) s.appUrl += "/";
  return s;
}

async function getQueue() {
  return (await chrome.storage.local.get({ queue: [] })).queue;
}
async function setQueue(q) {
  await chrome.storage.local.set({ queue: q });
  await chrome.action.setBadgeBackgroundColor({ color: "#5B5BD6" });
  await chrome.action.setBadgeText({ text: q.length ? String(q.length) : "" });
}

/** Adds a clip and tries to hand it to All Notes right away. */
export async function addClip(clip) {
  clip.id = crypto.randomUUID();
  clip.createdAt = Date.now();
  const q = await getQueue();
  q.push(clip);
  await setQueue(q);
  await deliver();
  return clip.id;
}

// Tabs we opened in the background just to deliver clips; closed after they confirm.
async function autoCloseTabs() {
  return (await chrome.storage.session.get({ autoClose: [] })).autoClose;
}

/** Sends waiting clips to an open All Notes tab, or opens one quietly in the background. */
async function deliver() {
  const q = await getQueue();
  if (!q.length) return;
  const { appUrl, instant } = await settings();
  const tabs = await chrome.tabs.query({ url: appUrl + "*" });
  if (tabs.length) {
    for (const t of tabs) chrome.tabs.sendMessage(t.id, { type: "deliver" }).catch(() => {});
    return;
  }
  if (!instant) return; // clips wait until you open All Notes yourself
  const pending = await autoCloseTabs();
  if (pending.length) return; // one is already on its way
  const tab = await chrome.tabs.create({ url: appUrl, active: false });
  await chrome.storage.session.set({ autoClose: [tab.id] });
  // Safety net: close it after 20 s even if something went wrong.
  setTimeout(async () => {
    const ids = await autoCloseTabs();
    if (ids.includes(tab.id)) {
      chrome.tabs.remove(tab.id).catch(() => {});
      await chrome.storage.session.set({ autoClose: [] });
    }
  }, 20000);
}

async function flashSaved() {
  await chrome.action.setBadgeBackgroundColor({ color: "#2E7D32" });
  await chrome.action.setBadgeText({ text: "✓" });
  setTimeout(async () => setQueue(await getQueue()), 2000);
}

// ---------------- messages from the popup and the All Notes page ----------------

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.type === "getClips") {
      reply({ clips: await getQueue() });
    } else if (msg.type === "ack") {
      const done = new Set(msg.ids || []);
      const left = (await getQueue()).filter((c) => !done.has(c.id));
      await setQueue(left);
      if (done.size) flashSaved();
      const ids = await autoCloseTabs();
      if (sender.tab && ids.includes(sender.tab.id) && !left.length) {
        await chrome.storage.session.set({ autoClose: [] });
        setTimeout(() => chrome.tabs.remove(sender.tab.id).catch(() => {}), 400);
      }
      reply({ ok: true });
    } else if (msg.type === "addClip") {
      const c = msg.clip || {};
      if ((PRO_KINDS.has(c.kind) || c.targetId) && !(await isPro())) {
        reply({ error: "pro" });
      } else {
        reply({ id: await addClip(c) });
      }
    } else if (msg.type === "status") {
      const lic = await recheck();
      const { notesIndex } = await chrome.storage.local.get({ notesIndex: [] });
      reply({
        pending: (await getQueue()).length,
        ...(await settings()),
        pro: PERSONAL_FULL || !!lic?.active,
        personal: PERSONAL_FULL,
        license: lic ? { email: lic.email, active: lic.active, problem: lic.problem || null, key: lic.key.slice(0, 4) + "…" + lic.key.slice(-4) } : null,
        proForSale: !!GUMROAD_PRODUCT_ID,
        buyUrl: BUY_URL,
        priceLabel: PRICE_LABEL,
        notesIndex,
      });
    } else if (msg.type === "activate") {
      reply(await activate(msg.key));
    } else if (msg.type === "removeLicense") {
      await removeLicense();
      reply({ ok: true });
    } else if (msg.type === "notesIndex") {
      // The All Notes page sends its note titles so the popup can offer "Add to an existing note".
      await chrome.storage.local.set({ notesIndex: (msg.notes || []).slice(0, 300) });
      reply({ ok: true });
    } else if (msg.type === "screenshot") {
      if (!(await isPro())) return reply({ error: "pro" });
      reply(await screenshotVisible(msg.windowId, msg.page, msg.targetId));
    } else if (msg.type === "areaSelected") {
      // Sent by the selection overlay drawn on the page.
      reply(await screenshotArea(sender.tab, msg));
    } else if (msg.type === "openApp") {
      await openApp();
      reply({ ok: true });
    } else if (msg.type === "deliverNow") {
      await deliver();
      reply({ ok: true });
    } else {
      reply({});
    }
  })();
  return true; // reply asynchronously
});

// ---------------- Pro: screenshots ----------------

function bytesToDataUrl(buf, mime) {
  return `data:${mime};base64,${toBase64(buf)}`;
}

/** Saves what is visible in the tab right now as an Image note. */
async function screenshotVisible(windowId, page, targetId) {
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: 90 });
    const id = await addClip({
      kind: "screenshot", url: page?.url || "", title: "Screenshot · " + (page?.title || ""),
      image: { dataUrl, mime: "image/jpeg", name: "screenshot.jpg" }, targetId: targetId || null,
    });
    return { id };
  } catch (e) {
    return { error: "Chrome didn't allow a screenshot of this page (" + e.message + ")." };
  }
}

/** The user dragged a box on the page: capture the tab and keep only that box. */
async function screenshotArea(tab, msg) {
  if (!tab || !(await isPro())) return { error: "pro" };
  try {
    const shot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const bitmap = await createImageBitmap(await (await fetch(shot)).blob());
    const scale = bitmap.width / (msg.viewportWidth || bitmap.width);
    const sx = Math.max(0, Math.round(msg.rect.x * scale));
    const sy = Math.max(0, Math.round(msg.rect.y * scale));
    const sw = Math.min(bitmap.width - sx, Math.round(msg.rect.w * scale));
    const sh = Math.min(bitmap.height - sy, Math.round(msg.rect.h * scale));
    if (sw < 4 || sh < 4) return { error: "too small" };
    const canvas = new OffscreenCanvas(sw, sh);
    canvas.getContext("2d").drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
    const blob = await canvas.convertToBlob({ type: "image/png" });
    const dataUrl = bytesToDataUrl(await blob.arrayBuffer(), "image/png");
    const id = await addClip({
      kind: "screenshot", url: tab.url || "", title: "Screenshot · " + (tab.title || ""),
      image: { dataUrl, mime: "image/png", name: "screenshot.png" }, targetId: msg.targetId || null,
    });
    return { id };
  } catch (e) {
    return { error: e.message };
  }
}

chrome.runtime.onStartup?.addListener(() => { recheck().catch(() => {}); });

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const ids = await autoCloseTabs();
  if (ids.includes(tabId)) await chrome.storage.session.set({ autoClose: [] });
});

// ---------------- toolbar icon and shortcut ----------------

/** Brings the All Notes tab to the front, or opens All Notes. */
async function openApp() {
  const { appUrl } = await settings();
  const [existing] = await chrome.tabs.query({ url: appUrl + "*" });
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
    // A tab we opened only to deliver clips is now the user's; don't auto-close it.
    const ids = await autoCloseTabs();
    if (ids.includes(existing.id)) await chrome.storage.session.set({ autoClose: [] });
    deliver();
  } else {
    await chrome.tabs.create({ url: appUrl });
  }
}

// Clicking the icon opens All Notes.
chrome.action.onClicked.addListener(() => { openApp(); });

/** Opens the save window for the current tab (Alt+Shift+S or the right-click menu). `query` adds e.g. "pro=1". */
async function openSaveWindow(tab, query = "") {
  const page = "popup.html" + (query ? "?" + query : "");
  try {
    await chrome.action.setPopup({ popup: page });
    await chrome.action.openPopup();
  } catch {
    // Older Chrome, or no focused window: show it as a small window instead.
    const t = tab || (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    await chrome.windows.create({
      url: "popup.html?tab=" + (t?.id ?? "") + (query ? "&" + query : ""), type: "popup", width: 380, height: 660, focused: true,
    }).catch(() => {});
  } finally {
    // Back to "click = open All Notes" (the open save window stays open).
    setTimeout(() => chrome.action.setPopup({ popup: "" }).catch(() => {}), 300);
  }
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "open-clipper") openSaveWindow(tab);
});

// ---------------- right-click menu ----------------

const ALL = ["page", "selection", "link", "image"];
const TYPE_ICONS = {
  TEXT: "📝", CHECKLIST: "☑️", CODE: "💻", LINK: "🔗", IMAGE: "🖼️", VIDEO: "🎬", AUDIO: "🎵", FILE: "📎",
  FINANCE: "🏦", COOKING: "🍲", EXPENSES: "🧾", REMINDER: "⏰",
};
const MENU_NOTES = 12;
let menuKey = "";

/** Builds the right-click menu. Pro items show when Pro is on (or on sale, marked ⭐). */
async function buildMenus(force = false) {
  const pro = await isPro();
  const showPro = pro || !!GUMROAD_PRODUCT_ID;
  const star = pro ? "" : " ⭐";
  const { notesIndex } = await chrome.storage.local.get({ notesIndex: [] });
  const notes = (notesIndex || []).slice(0, MENU_NOTES);
  const key = JSON.stringify([pro, showPro, notes.map((n) => [n.id, n.title, n.type])]);
  if (!force && key === menuKey) return;
  menuKey = key;
  await chrome.contextMenus.removeAll();
  const add = (o) => chrome.contextMenus.create(o, () => void chrome.runtime.lastError);
  add({ id: "page", title: "Save page to All Notes", contexts: ["page"] });
  add({ id: "selection", title: "Save selected text to All Notes", contexts: ["selection"] });
  add({ id: "link", title: "Save link to All Notes", contexts: ["link"] });
  add({ id: "image", title: "Save image to All Notes", contexts: ["image"] });
  if (showPro) {
    add({ id: "sep1", type: "separator", contexts: ALL });
    add({ id: "to", title: "Add to a note" + star, contexts: ALL });
    if (pro) {
      if (notes.length) {
        for (const n of notes) {
          add({ id: "to:" + n.id, parentId: "to", title: `${TYPE_ICONS[n.type] || "📄"} ${(n.title || "Untitled").slice(0, 50)}`, contexts: ALL });
        }
        add({ id: "to-sep", parentId: "to", type: "separator", contexts: ALL });
      }
      add({ id: "to-more", parentId: "to", title: notes.length ? "Other note…" : "Open All Notes once to list your notes", contexts: ALL });
    }
    add({ id: "article", title: "Save full article" + star, contexts: ["page", "selection"] });
    add({ id: "shot", title: "Screenshot" + star, contexts: ALL });
    if (pro) {
      add({ id: "shot-visible", parentId: "shot", title: "Visible part of the page", contexts: ALL });
      add({ id: "shot-area", parentId: "shot", title: "Select an area…", contexts: ALL });
    }
    add({ id: "tabs", title: "Save all tabs in this window" + star, contexts: ["page"] });
  }
  add({ id: "sep2", type: "separator", contexts: ALL });
  add({ id: "more", title: "More save options…  (Alt+Shift+S)", contexts: ALL });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.action.setPopup({ popup: "" }).catch(() => {});
  buildMenus(true);
  setQueue([]).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => { buildMenus(true); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.notesIndex || changes.license)) buildMenus();
});

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Downloads a picture (needs the "save images" permission the popup asks for). */
async function fetchImage(src) {
  if (src.startsWith("data:image/")) {
    const mime = src.slice(5, src.indexOf(";"));
    return { dataUrl: src, mime };
  }
  const allowed = await chrome.permissions.contains({ origins: ["<all_urls>"] });
  if (!allowed) return null;
  const r = await fetch(src, { credentials: "include" });
  if (!r.ok) return null;
  const mime = r.headers.get("content-type")?.split(";")[0] || "image/jpeg";
  if (!mime.startsWith("image/")) return null;
  const buf = await r.arrayBuffer();
  if (buf.byteLength > MAX_IMAGE_BYTES) return null;
  return { dataUrl: `data:${mime};base64,${toBase64(buf)}`, mime };
}

/** The highlighted text with its line breaks (the menu's own copy loses them). */
async function selectedText(tab, fallback) {
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => String(getSelection()) });
    return (res?.result || "").trim() || fallback || "";
  } catch {
    return fallback || "";
  }
}

/** What a right-click on this spot should save: the selection, the link, the picture, or the page. */
async function clipFromClick(info, tab, page) {
  if (info.selectionText) return { kind: "selection", ...page, text: await selectedText(tab, info.selectionText) };
  if (info.linkUrl) return { kind: "link", url: info.linkUrl, title: "", fromUrl: page.url, fromTitle: page.title };
  if (info.srcUrl && info.mediaType === "image") {
    const img = await fetchImage(info.srcUrl).catch(() => null);
    if (img) {
      const name = decodeURIComponent((info.srcUrl.split("?")[0].split("/").pop() || "image").slice(0, 80)) || "image";
      return { kind: "image", ...page, image: { ...img, name } };
    }
    // Not allowed to download it: save the picture's address instead.
    return { kind: "link", url: info.srcUrl, title: "Image from " + (page.title || page.url), fromUrl: page.url, fromTitle: page.title };
  }
  return { kind: "page", ...page };
}

const PRO_MENU = new Set(["to", "to-more", "article", "shot", "shot-visible", "shot-area", "tabs"]);

async function onMenuClick(info, tab) {
  const id = String(info.menuItemId);
  if (id === "more" || id === "to-more") return openSaveWindow(tab);
  if ((PRO_MENU.has(id) || id.startsWith("to:")) && !(await isPro())) return openSaveWindow(tab, "pro=1");
  const page = { url: tab?.url || info.pageUrl || "", title: tab?.title || "" };

  if (id === "page") return addClip({ kind: "page", ...page });
  if (id === "selection") return addClip({ kind: "selection", ...page, text: await selectedText(tab, info.selectionText) });
  if (id === "link") return addClip({ kind: "link", url: info.linkUrl, title: info.selectionText || "", fromUrl: page.url, fromTitle: page.title });
  if (id === "image") return addClip(await clipFromClick({ srcUrl: info.srcUrl, mediaType: "image" }, tab, page));

  if (id.startsWith("to:")) {
    const clip = await clipFromClick(info, tab, page);
    return addClip({ ...clip, targetId: id.slice(3) });
  }
  if (id === "article") {
    try {
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractArticle });
      const a = res?.result;
      if (!a?.blocks?.length) return flashError();
      const { text, spans } = articleToNote(a, page.url, "");
      return addClip({ kind: "article", url: page.url, title: a.title || page.title, text, spans });
    } catch {
      return flashError();
    }
  }
  if (id === "shot-visible") {
    const r = await screenshotVisible(tab.windowId, page, null);
    if (r.error) flashError();
    return;
  }
  if (id === "shot-area") {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: areaPicker, args: [null] });
    } catch {
      flashError();
    }
    return;
  }
  if (id === "tabs") {
    // Reading other tabs needs Chrome's "tabs" permission; it can only be granted from the save window.
    if (!(await chrome.permissions.contains({ permissions: ["tabs"] }))) return openSaveWindow(tab, "do=tabs");
    const tabs = (await chrome.tabs.query({ windowId: tab.windowId })).filter((t) => /^https?:/.test(t.url || ""));
    if (!tabs.length) return flashError();
    const when = new Date().toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
    return addClip({ kind: "tabs", title: `${tabs.length} tabs · ${when}`, url: "", links: tabs.map((t) => ({ url: t.url, title: t.title || "" })) });
  }
}
chrome.contextMenus.onClicked.addListener(onMenuClick);
self.__clipper = { buildMenus, onMenuClick }; // used by automated tests

async function flashError() {
  await chrome.action.setBadgeBackgroundColor({ color: "#C62828" });
  await chrome.action.setBadgeText({ text: "!" });
  setTimeout(async () => setQueue(await getQueue()), 2500);
}
