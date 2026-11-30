// All Notes Clipper — background worker.
// Clips wait in a queue (chrome.storage) until the All Notes web app confirms it saved them,
// so nothing is lost even if All Notes isn't open.

const DEFAULT_APP_URL = "https://jsn01000111.github.io/allnotes-web/";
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
      reply({ id: await addClip(msg.clip) });
    } else if (msg.type === "status") {
      reply({ pending: (await getQueue()).length, ...(await settings()) });
    } else if (msg.type === "deliverNow") {
      await deliver();
      reply({ ok: true });
    } else {
      reply({});
    }
  })();
  return true; // reply asynchronously
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const ids = await autoCloseTabs();
  if (ids.includes(tabId)) await chrome.storage.session.set({ autoClose: [] });
});

// ---------------- right-click menu ----------------

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "page", title: "Save page to All Notes", contexts: ["page"] });
    chrome.contextMenus.create({ id: "selection", title: "Save selected text to All Notes", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "link", title: "Save link to All Notes", contexts: ["link"] });
    chrome.contextMenus.create({ id: "image", title: "Save image to All Notes", contexts: ["image"] });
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
