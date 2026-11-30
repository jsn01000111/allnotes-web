// All Notes Clipper — background worker.
// Clips wait in a queue (chrome.storage) until the All Notes web app confirms it saved them,
// so nothing is lost even if All Notes isn't open.

import { activate, getLicense, isPro, recheck, removeLicense } from "./license.js";
import { BUY_URL, GUMROAD_PRODUCT_ID, PERSONAL_FULL, PRICE_LABEL } from "./config.js";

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

/** Opens the save window for the current tab (Alt+Shift+S or the right-click menu). */
async function openSaveWindow(tab) {
  try {
    await chrome.action.setPopup({ popup: "popup.html" });
    await chrome.action.openPopup();
  } catch {
    // Older Chrome, or no focused window: show it as a small window instead.
    const t = tab || (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    await chrome.windows.create({
      url: "popup.html?tab=" + (t?.id ?? ""), type: "popup", width: 380, height: 640, focused: true,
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

chrome.runtime.onInstalled.addListener((details) => {
  chrome.action.setPopup({ popup: "" }).catch(() => {});
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "page", title: "Save page to All Notes", contexts: ["page"] });
    chrome.contextMenus.create({ id: "selection", title: "Save selected text to All Notes", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "link", title: "Save link to All Notes", contexts: ["link"] });
    chrome.contextMenus.create({ id: "image", title: "Save image to All Notes", contexts: ["image"] });
    chrome.contextMenus.create({ id: "sep", type: "separator", contexts: ["page", "selection", "link", "image"] });
    chrome.contextMenus.create({ id: "more", title: "More save options…  (Alt+Shift+S)", contexts: ["page", "selection", "link", "image"] });
  });
  setQueue([]).catch(() => {});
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

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "more") return openSaveWindow(tab);
  const page = { url: tab?.url || info.pageUrl || "", title: tab?.title || "" };
  if (info.menuItemId === "page") {
    await addClip({ kind: "page", ...page });
  } else if (info.menuItemId === "selection") {
    await addClip({ kind: "selection", ...page, text: info.selectionText || "" });
  } else if (info.menuItemId === "link") {
    await addClip({ kind: "link", url: info.linkUrl, title: info.selectionText || "", fromUrl: page.url, fromTitle: page.title });
  } else if (info.menuItemId === "image") {
    const img = await fetchImage(info.srcUrl).catch(() => null);
    if (img) {
      const name = decodeURIComponent((info.srcUrl.split("?")[0].split("/").pop() || "image").slice(0, 80)) || "image";
      await addClip({ kind: "image", ...page, image: { ...img, name } });
    } else {
      // Not allowed to download it: save the picture's address instead.
      await addClip({ kind: "link", url: info.srcUrl, title: "Image from " + (page.title || page.url), fromUrl: page.url, fromTitle: page.title });
    }
  }
});
