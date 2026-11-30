// All Notes — web version. Works offline in the browser and uses the same
// backup format as the Android app, so notes can be merged both ways.
import { createZip, readZip } from "./zip.js";

// ======================= Note types =======================

const TYPES = {
  TEXT: { label: "Text", icon: "📝", hint: "Writing with formatting" },
  CHECKLIST: { label: "Checklist", icon: "☑️", hint: "To-dos" },
  CODE: { label: "Code", icon: "💻", hint: "Snippets" },
  LINK: { label: "Link", icon: "🔗", hint: "Bookmarks" },
  IMAGE: { label: "Images", icon: "🖼️", hint: "Photos" },
  VIDEO: { label: "Video", icon: "🎬", hint: "Clips" },
  AUDIO: { label: "Audio", icon: "🎵", hint: "Voice & music" },
  FILE: { label: "Files", icon: "📎", hint: "Any file" },
  FINANCE: { label: "Finance", icon: "🏦", hint: "Loans & debts" },
  COOKING: { label: "Cooking", icon: "🍲", hint: "Recipes" },
  EXPENSES: { label: "Expenses", icon: "🧾", hint: "Daily spending" },
  REMINDER: { label: "Reminder", icon: "⏰", hint: "Alarm & events" },
};
/** Types you can create and fully edit on the web. The rest are edited in the phone app. */
const WEB_EDITABLE = ["TEXT", "CHECKLIST", "CODE", "LINK", "IMAGE", "VIDEO", "AUDIO", "FILE"];
const ACCEPT = { IMAGE: "image/*", VIDEO: "video/*", AUDIO: "audio/*", FILE: "*/*" };

const COLORS_LIGHT = [null, "#FFF1A8", "#FFD3CF", "#D4F2D2", "#D3E6FF", "#E6D6FF", "#FFE0BF"];
const COLORS_DARK = [null, "#5B5220", "#5E2D2A", "#2A4C2C", "#263F5E", "#45305E", "#5E4226"];
const CODE_LANGUAGES = ["HTML", "CSS", "JavaScript", "XML", "JSON", "TypeScript", "PHP", "Kotlin", "Java", "Python",
  "SQL", "Bash", "C", "C++", "C#", "Go", "Rust", "Dart", "Swift", "Ruby", "Lua", "YAML", "Markdown"];

// Same colors as the phone app's formatting bar (stored as Java ints).
const TEXT_COLORS = [0xFFE53935, 0xFFFB8C00, 0xFFF9A825, 0xFF43A047, 0xFF00897B, 0xFF1E88E5, 0xFF8E24AA, 0xFFD81B60, 0xFF757575].map((c) => c | 0);
const HIGHLIGHTS = [0xFFFFF176, 0xFFC5E1A5, 0xFF81D4FA, 0xFFF8BBD0, 0xFFFFCC80, 0xFFCE93D8].map((c) => c | 0);

// ======================= Storage (IndexedDB) =======================

let db;
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("allnotes-web", 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore("notes", { keyPath: "id" });
      d.createObjectStore("media");
      d.createObjectStore("meta");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function store(name, mode = "readonly") {
  return db.transaction(name, mode).objectStore(name);
}
function reqP(r) {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
const dbAll = (name) => reqP(store(name).getAll());
const dbAllKeys = (name) => reqP(store(name).getAllKeys());
const dbGet = (name, key) => reqP(store(name).get(key));
const dbPut = (name, value, key) => reqP(key === undefined ? store(name, "readwrite").put(value) : store(name, "readwrite").put(value, key));
const dbDel = (name, key) => reqP(store(name, "readwrite").delete(key));
const dbClear = (name) => reqP(store(name, "readwrite").clear());

// ======================= State & helpers =======================

let notes = [];
let query = "";
let filter = null;
let editingId = null;
const mediaUrls = new Map();

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const now = () => Date.now();
const uuid = () => crypto.randomUUID();
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDate = (ms) => new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const normalizeUrl = (u) => (/^[a-z]+:\/\//i.test(u.trim()) ? u.trim() : "https://" + u.trim());
const domainOf = (u) => { try { return new URL(normalizeUrl(u)).hostname.replace(/^www\./, ""); } catch { return u; } };
const money = (v, cur) => (cur || "") + Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const intToCss = (v) => "#" + ((v >>> 0) & 0xffffff).toString(16).padStart(6, "0");

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 2600);
}

function isDark() {
  const pref = localStorage.getItem("theme") || "auto";
  return pref === "dark" || (pref === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
}
function noteBg(n) {
  const list = isDark() ? COLORS_DARK : COLORS_LIGHT;
  return list[n.color || 0] || null;
}

/** All media file names a note uses (same rule as the app). */
function mediaFiles(n) {
  const out = (n.attachments || []).map((a) => a.fileName);
  (n.links || []).forEach((l) => l.preview?.imageFile && out.push(l.preview.imageFile));
  (n.recipe?.steps || []).forEach((s) => (s.media || []).forEach((m) => out.push(m.fileName)));
  (n.recipe?.ingredients || []).forEach((i) => (i.media || []).forEach((m) => out.push(m.fileName)));
  return out.filter(Boolean);
}

async function mediaUrl(fileName) {
  if (mediaUrls.has(fileName)) return mediaUrls.get(fileName);
  const rec = await dbGet("media", fileName);
  if (!rec) return null;
  const url = URL.createObjectURL(rec.blob);
  mediaUrls.set(fileName, url);
  return url;
}
/** Fills in <img/video/audio data-media="..."> after rendering. */
async function hydrateMedia(root) {
  for (const el of $$("[data-media]", root)) {
    const url = await mediaUrl(el.dataset.media);
    if (url) el.src = url;
    else el.classList.add("missing");
  }
}

function plainText(n) {
  switch (n.type) {
    case "CHECKLIST": return (n.items || []).map((i) => (i.checked ? "☑ " : "☐ ") + i.text).join("\n");
    case "LINK": return (n.links || []).map((l) => normalizeUrl(l.url)).join("\n") + (n.content ? "\n\n" + n.content : "");
    default: return n.content || "";
  }
}

function matches(n, q) {
  if (!q) return true;
  q = q.toLowerCase();
  const hay = [n.title, n.locked ? "" : plainText(n), n.language,
    ...(n.attachments || []).map((a) => a.name),
    ...(n.links || []).map((l) => (l.preview?.title || "") + " " + (l.preview?.description || "")),
  ].join(" ").toLowerCase();
  return hay.includes(q);
}

// ======================= Rich text (same format as the app) =======================

const PARA = new Set(["heading", "bullet"]);

/** Turns text + spans into HTML with bold, italic, colors, headings and bullets. */
function richHtml(text, spans = []) {
  text = text || "";
  spans = spans.filter((s) => s && s.e > s.s);
  const inline = spans.filter((s) => !PARA.has(s.k));
  const html = [];
  let inList = false;
  let pos = 0;
  for (const line of text.split("\n")) {
    const ls = pos, le = pos + line.length;
    pos = le + 1;
    const heading = spans.some((s) => s.k === "heading" && s.s < Math.max(le, ls + 1) && s.e > ls);
    const bullet = spans.some((s) => s.k === "bullet" && s.s <= ls && s.e > ls);
    // Inline pieces of this line.
    const cuts = new Set([ls, le]);
    inline.forEach((s) => { if (s.s > ls && s.s < le) cuts.add(s.s); if (s.e > ls && s.e < le) cuts.add(s.e); });
    const pts = [...cuts].sort((a, b) => a - b);
    let inner = "";
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      let seg = esc(text.slice(a, b));
      const on = inline.filter((s) => s.s <= a && s.e >= b);
      for (const s of on) {
        if (s.k === "bold") seg = `<b>${seg}</b>`;
        else if (s.k === "italic") seg = `<i>${seg}</i>`;
        else if (s.k === "underline") seg = `<u>${seg}</u>`;
        else if (s.k === "strike") seg = `<s>${seg}</s>`;
        else if (s.k === "color") seg = `<span style="color:${intToCss(s.v)}">${seg}</span>`;
        else if (s.k === "highlight") seg = `<mark style="background:${intToCss(s.v)}">${seg}</mark>`;
      }
      inner += seg;
    }
    if (!inner) inner = "<br>";
    if (heading) inner = `<span class="rt-h">${inner}</span>`;
    if (bullet) {
      if (!inList) { html.push("<ul>"); inList = true; }
      html.push(`<li>${inner}</li>`);
    } else {
      if (inList) { html.push("</ul>"); inList = false; }
      html.push(`<div>${inner}</div>`);
    }
  }
  if (inList) html.push("</ul>");
  return html.join("");
}

/** Keeps formatting in place while the text is edited (finds the changed part of the text). */
function adjustSpans(oldT, newT, spans) {
  if (!spans?.length || oldT === newT) return spans || [];
  // Never let formatting point past the end of the text.
  spans = spans.map((x) => ({ ...x, s: Math.min(x.s, oldT.length), e: Math.min(x.e, oldT.length) }));
  let p = 0;
  while (p < oldT.length && p < newT.length && oldT[p] === newT[p]) p++;
  let q = 0;
  while (q < oldT.length - p && q < newT.length - p && oldT[oldT.length - 1 - q] === newT[newT.length - 1 - q]) q++;
  const oldEnd = oldT.length - q, newEnd = newT.length - q;
  const delta = newT.length - oldT.length;
  const inserted = newEnd - p;
  const startsNewLine = newT[p] === "\n";
  const map = (i, isEnd, kind) => {
    if (i < p) return i;
    if (i === p) {
      // Typing at the end of a style continues it (like the app), but a new line ends
      // colors/bold/etc.; lists and headings carry on to the new line.
      const grow = isEnd && oldEnd === p && (!startsNewLine || PARA.has(kind));
      return grow ? i + inserted : i;
    }
    if (i >= oldEnd) return i + delta;
    return isEnd ? newEnd : p;
  };
  return spans.map((s) => ({ ...s, s: map(s.s, false, s.k), e: map(s.e, true, s.k) })).filter((s) => s.e > s.s);
}

function lineBounds(text, s, e) {
  const ls = s <= 0 ? 0 : text.lastIndexOf("\n", s - 1) + 1;
  const nl = text.indexOf("\n", Math.max(e - 1, ls));
  return [ls, nl < 0 ? text.length : nl + 1];
}
function covered(text, spans, s, e, kind, v) {
  const list = spans.filter((x) => x.k === kind && (v === undefined || x.v === v));
  for (let i = s; i < e; i++) {
    if (text[i] === "\n") continue;
    if (!list.some((x) => x.s <= i && x.e > i)) return false;
  }
  return e > s;
}
function removeKind(spans, s, e, kind) {
  const out = [];
  for (const x of spans) {
    if (x.k !== kind || x.e <= s || x.s >= e) { out.push(x); continue; }
    if (PARA.has(kind)) continue;
    if (x.s < s) out.push({ ...x, e: s });
    if (x.e > e) out.push({ ...x, s: e });
  }
  return out;
}
/** Turns a format on/off for the selected text (like the app's formatting bar). */
function toggleFormat(text, spans, s, e, kind, v = 0) {
  if (PARA.has(kind)) {
    const [ls, le] = lineBounds(text, s, e);
    if (covered(text, spans, ls, le, kind)) return removeKind(spans, ls, le, kind);
    return [...removeKind(spans, ls, le, kind), { k: kind, s: ls, e: le, v: 0 }];
  }
  if (s === e) { toast("Select some text first"); return spans; }
  const colorKind = kind === "color" || kind === "highlight";
  const on = covered(text, spans, s, e, kind, colorKind ? v : undefined);
  const rest = removeKind(spans, s, e, kind);
  return on ? rest : [...rest, { k: kind, s, e, v }];
}

// ======================= Saving =======================

async function loadNotes() {
  notes = await dbAll("notes");
}
async function saveNote(n, { touch = true } = {}) {
  if (touch) n.updatedAt = now();
  await dbPut("notes", n);
  const i = notes.findIndex((x) => x.id === n.id);
  if (i >= 0) notes[i] = n; else notes.unshift(n);
  renderList();
  updateExportBadge();
}
async function deleteNote(n) {
  await dbDel("notes", n.id);
  notes = notes.filter((x) => x.id !== n.id);
  await cleanupMedia();
  renderList();
}
/** Removes stored files no note uses any more. */
async function cleanupMedia() {
  const used = new Set(notes.flatMap(mediaFiles));
  for (const key of await dbAllKeys("media")) if (!used.has(key)) await dbDel("media", key);
}

function newNote(type, extra = {}) {
  const t = now();
  return {
    id: uuid(), type, title: "", content: "", links: [], language: "", items: [], attachments: [],
    pinned: false, color: 0, locked: false, createdAt: t, updatedAt: t, ...extra,
  };
}

function isEmpty(n) {
  return !n.title?.trim() && !n.content?.trim() && !(n.links || []).some((l) => l.url?.trim()) &&
    !(n.items || []).some((i) => i.text?.trim()) && !(n.attachments || []).length &&
    !(n.debts || []).length && !(n.expenses || []).length && !n.recipe && !n.reminder;
}

// ======================= Main list =======================

function cardBody(n) {
  if (n.locked) return `<p class="muted">🔒 Locked in the phone app</p>`;
  switch (n.type) {
    case "TEXT": return n.content ? `<div class="rt clamp">${richHtml(n.content.slice(0, 1500), n.spans || [])}</div>` : "";
    case "CHECKLIST": {
      const items = (n.items || []).filter((i) => i.text);
      const done = items.filter((i) => i.checked).length;
      return items.slice(0, 6).map((i) => `<div class="${i.checked ? "done" : ""}">${i.checked ? "☑" : "☐"} ${esc(i.text)}</div>`).join("") +
        (items.length ? `<p class="muted small">${done}/${items.length} done</p>` : "");
    }
    case "CODE": return n.content ? `<pre class="code small">${esc(n.content.slice(0, 500))}</pre>` : "";
    case "LINK": {
      const links = (n.links || []).filter((l) => l.url);
      const img = links.find((l) => l.preview?.imageFile)?.preview.imageFile;
      return (img ? `<img class="cover" data-media="${esc(img)}" alt="">` : "") +
        links.slice(0, 5).map((l) => `<div class="small link">🔗 ${esc(l.preview?.title || domainOf(l.url))}</div>`).join("") +
        (n.content ? `<p class="muted small clamp3">${esc(n.content)}</p>` : "");
    }
    case "IMAGE": case "VIDEO": {
      const first = (n.attachments || [])[0];
      if (!first) return n.content ? `<p class="muted small">${esc(n.content)}</p>` : "";
      const media = first.mime?.startsWith("video/")
        ? `<video class="cover" data-media="${esc(first.fileName)}" muted preload="metadata"></video>`
        : `<img class="cover" data-media="${esc(first.fileName)}" alt="">`;
      return media + ((n.attachments || []).length > 1 ? `<p class="muted small">${n.attachments.length} items</p>` : "");
    }
    case "AUDIO": case "FILE":
      return (n.attachments || []).slice(0, 4).map((a) => `<div class="small">${n.type === "AUDIO" ? "🎵" : "📄"} ${esc(a.name)}</div>`).join("");
    case "FINANCE": {
      const owed = (n.debts || []).reduce((s, d) => s + Math.max(0, d.balance || 0), 0);
      const monthly = (n.debts || []).filter((d) => (d.balance || 0) > 0.005).reduce((s, d) => s + (d.monthly || 0), 0);
      return `<div class="big">${money(owed, n.currency)}</div><p class="muted small">owed · ${money(monthly, n.currency)}/month</p>`;
    }
    case "COOKING": {
      const ing = (n.recipe?.ingredients || []).filter((i) => i.name);
      const img = (n.attachments || [])[0]?.fileName ||
        (n.recipe?.steps || []).flatMap((s) => s.media || [])[0]?.fileName ||
        (n.recipe?.ingredients || []).flatMap((i) => i.media || [])[0]?.fileName;
      return (img ? `<img class="cover" data-media="${esc(img)}" alt="">` : "") +
        ing.slice(0, 4).map((i) => `<div class="small">• ${esc(i.name)}</div>`).join("");
    }
    case "EXPENSES": {
      const d = new Date();
      const month = (n.expenses || []).filter((e) => { const x = new Date(e.date); return x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear(); });
      return `<div class="big">${money(month.reduce((s, e) => s + e.amount, 0), n.currency)}</div><p class="muted small">spent this month</p>`;
    }
    case "REMINDER": {
      const r = n.reminder;
      return r ? `<div>⏰ ${esc(new Date(r.at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</div>
        <p class="muted small">${r.repeat && r.repeat !== "NONE" ? esc(r.repeat.toLowerCase()) : r.done ? "Done" : "Once"}</p>` : "";
    }
    default: return "";
  }
}

function renderList() {
  const visible = notes
    .filter((n) => (!filter || n.type === filter) && matches(n, query))
    .sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));

  const counts = {};
  notes.forEach((n) => (counts[n.type] = (counts[n.type] || 0) + 1));
  $("#chips").innerHTML =
    `<button class="chip ${!filter ? "on" : ""}" data-filter="">All ${notes.length}</button>` +
    Object.entries(TYPES).filter(([k]) => counts[k]).map(([k, t]) =>
      `<button class="chip ${filter === k ? "on" : ""}" data-filter="${k}">${t.icon} ${t.label} ${counts[k]}</button>`).join("");

  const grid = $("#grid");
  if (!visible.length) {
    grid.innerHTML = `<div class="empty">${notes.length ? "No matching notes" :
      "No notes yet.<br>Tap <b>＋ New</b>, or <b>Import</b> a backup from the phone app."}</div>`;
    return;
  }
  grid.innerHTML = visible.map((n) => {
    const t = TYPES[n.type] || { icon: "📄", label: n.type };
    const bg = noteBg(n);
    const title = n.title || n.links?.[0]?.preview?.title || "";
    return `<article class="card" data-id="${esc(n.id)}" ${bg ? `style="background:${bg}"` : ""}>
      <div class="card-head"><span>${t.icon} ${esc(t.label)}</span>${n.pinned ? "<span>📌</span>" : ""}</div>
      ${title ? `<h3>${esc(title)}</h3>` : ""}
      ${cardBody(n)}
    </article>`;
  }).join("");
  hydrateMedia(grid);
}

// ======================= Editor =======================

function closeEditor() {
  const n = notes.find((x) => x.id === editingId);
  editingId = null;
  $("#editor").classList.remove("open");
  document.body.classList.remove("no-scroll");
  if (n && isEmpty(n)) deleteNote(n);
}

function openEditor(id) {
  const n = notes.find((x) => x.id === id);
  if (!n) return;
  editingId = id;
  const t = TYPES[n.type] || { icon: "📄", label: n.type };
  const editable = WEB_EDITABLE.includes(n.type) && !n.locked;
  const ed = $("#editor");
  ed.innerHTML = `
    <div class="ed-panel" ${noteBg(n) ? `style="background:${noteBg(n)}"` : ""}>
      <header class="ed-bar">
        <button class="icon" data-act="close" title="Back">←</button>
        <span class="ed-type">${t.icon} ${esc(t.label)}</span>
        <button class="icon" data-act="pin" title="Pin">${n.pinned ? "📌" : "📍"}</button>
        <select data-act="color" title="Color">${COLORS_LIGHT.map((c, i) =>
          `<option value="${i}" ${i === (n.color || 0) ? "selected" : ""}>${["Default", "Yellow", "Red", "Green", "Blue", "Purple", "Orange"][i]}</option>`).join("")}</select>
        <button class="icon" data-act="copy" title="Copy text">⧉</button>
        <button class="icon danger" data-act="delete" title="Delete">🗑</button>
      </header>
      <div class="ed-body">
        <input class="title" placeholder="Title" value="${esc(n.title)}" ${editable ? "" : "disabled"}>
        <div id="ed-content"></div>
        <p class="muted small">Created ${fmtDate(n.createdAt)} · Edited ${fmtDate(n.updatedAt)}</p>
      </div>
    </div>`;
  ed.classList.add("open");
  document.body.classList.add("no-scroll");

  const save = debounce(() => saveNote(n), 400);
  $(".title", ed).addEventListener("input", (e) => { n.title = e.target.value; save(); });
  ed.onclick = async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "close" || e.target === ed) closeEditor();
    if (act === "pin") { n.pinned = !n.pinned; e.target.textContent = n.pinned ? "📌" : "📍"; saveNote(n); }
    if (act === "copy") { await navigator.clipboard.writeText([n.title, plainText(n)].filter(Boolean).join("\n\n")); toast("Copied"); }
    if (act === "delete" && confirm("Delete this note from the web version?")) { editingId = null; ed.classList.remove("open"); document.body.classList.remove("no-scroll"); deleteNote(n); }
  };
  $('[data-act="color"]', ed).addEventListener("change", (e) => { n.color = +e.target.value; saveNote(n); openEditor(n.id); });

  const box = $("#ed-content", ed);
  if (n.locked) {
    box.innerHTML = `<div class="notice">🔒 This note is locked in the phone app. <button data-show>Show anyway</button></div>`;
    $("[data-show]", box).onclick = () => { box.innerHTML = readOnlyView(n); hydrateMedia(box); };
    return;
  }
  ({
    TEXT: textEditor, CHECKLIST: checklistEditor, CODE: codeEditor, LINK: linkEditor,
    IMAGE: mediaEditor, VIDEO: mediaEditor, AUDIO: mediaEditor, FILE: mediaEditor,
  }[n.type] || ((b, x) => { b.innerHTML = readOnlyView(x); hydrateMedia(b); }))(box, n, save);
}

function descriptionField(box, n, save, placeholder = "Description") {
  const ta = document.createElement("textarea");
  ta.className = "plain";
  ta.placeholder = placeholder;
  ta.value = n.content || "";
  ta.rows = 3;
  ta.oninput = () => { n.content = ta.value; save(); };
  box.appendChild(ta);
}

// ---------- Text with formatting ----------
function textEditor(box, n, save) {
  n.spans = n.spans || [];
  box.innerHTML = `
    <div class="fmt">
      <button data-f="bold"><b>B</b></button><button data-f="italic"><i>I</i></button>
      <button data-f="underline"><u>U</u></button><button data-f="strike"><s>S</s></button>
      <button data-f="heading">H</button><button data-f="bullet">• List</button>
      <span class="sep"></span>
      ${TEXT_COLORS.map((c) => `<button class="dot" data-f="color" data-v="${c}" style="background:${intToCss(c)}" title="Text color"></button>`).join("")}
      <span class="sep"></span>
      ${HIGHLIGHTS.map((c) => `<button class="dot hl" data-f="highlight" data-v="${c}" style="background:${intToCss(c)}" title="Highlight"></button>`).join("")}
      <button data-f="clear" title="Clear formatting">✕ Clear</button>
    </div>
    <textarea class="plain body" placeholder="Start writing…" rows="12"></textarea>
    <p class="muted small">Select text, then tap a format. Preview:</p>
    <div class="rt preview"></div>`;
  const ta = $("textarea", box), pv = $(".preview", box);
  ta.value = n.content || "";
  let last = ta.value;
  const show = () => { pv.innerHTML = richHtml(n.content || "", n.spans); };
  show();
  ta.oninput = () => {
    n.spans = adjustSpans(last, ta.value, n.spans);
    n.content = last = ta.value;
    show();
    save();
  };
  $(".fmt", box).onclick = (e) => {
    const b = e.target.closest("[data-f]");
    if (!b) return;
    const s = ta.selectionStart, en = ta.selectionEnd, f = b.dataset.f;
    if (f === "clear") {
      const [ls, le] = s === en ? lineBounds(ta.value, s, en) : [s, en];
      ["bold", "italic", "underline", "strike", "color", "highlight", "heading", "bullet"].forEach((k) => (n.spans = removeKind(n.spans, ls, le, k)));
    } else {
      n.spans = toggleFormat(ta.value, n.spans, s, en, f, b.dataset.v ? +b.dataset.v : 0);
    }
    show();
    saveNote(n);
    ta.focus();
    ta.setSelectionRange(s, en);
  };
}

// ---------- Checklist ----------
function checklistEditor(box, n, save) {
  n.items = n.items || [];
  const draw = () => {
    box.innerHTML = n.items.map((i) => `
      <div class="row" data-id="${esc(i.id)}">
        <input type="checkbox" ${i.checked ? "checked" : ""}>
        <input class="plain grow ${i.checked ? "done" : ""}" value="${esc(i.text)}" placeholder="List item">
        <button class="icon" data-del title="Remove">✕</button>
      </div>`).join("") +
      `<div class="row"><span class="plus">＋</span><input class="plain grow" data-new placeholder="Add item, press Enter"></div>
       ${n.items.some((i) => i.checked) ? `<button data-clear>Clear done</button>` : ""}`;
    $$(".row[data-id]", box).forEach((row) => {
      const it = n.items.find((i) => i.id === row.dataset.id);
      const [cb, input] = $$("input", row);
      cb.onchange = () => { it.checked = cb.checked; saveNote(n); draw(); };
      input.oninput = () => { it.text = input.value; save(); };
      $("[data-del]", row).onclick = () => { n.items = n.items.filter((x) => x !== it); saveNote(n); draw(); };
    });
    const add = $("[data-new]", box);
    add.onkeydown = (e) => {
      if (e.key === "Enter" && add.value.trim()) {
        n.items.push({ id: uuid(), text: add.value.trim(), checked: false });
        saveNote(n); draw(); $("[data-new]", box).focus();
      }
    };
    const clr = $("[data-clear]", box);
    if (clr) clr.onclick = () => { n.items = n.items.filter((i) => !i.checked); saveNote(n); draw(); };
  };
  draw();
}

// ---------- Code ----------
function codeEditor(box, n, save) {
  box.innerHTML = `
    <div class="row">
      <select data-lang><option value="">Language…</option>${CODE_LANGUAGES.map((l) =>
        `<option ${l.toLowerCase() === (n.language || "").toLowerCase() ? "selected" : ""}>${l}</option>`).join("")}</select>
      <span class="grow"></span>
      <button data-paste>📋 Paste</button><button data-copy>⧉ Copy all</button>
    </div>
    <textarea class="code body" spellcheck="false" placeholder="// write or paste code here" rows="18"></textarea>`;
  const ta = $("textarea", box);
  ta.value = n.content || "";
  ta.oninput = () => { n.content = ta.value; save(); };
  ta.onkeydown = (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      ta.setRangeText("  ", ta.selectionStart, ta.selectionEnd, "end");
      ta.oninput();
    }
  };
  $("[data-lang]", box).onchange = (e) => { n.language = e.target.value; saveNote(n); };
  $("[data-copy]", box).onclick = async () => { await navigator.clipboard.writeText(ta.value); toast("Code copied"); };
  $("[data-paste]", box).onclick = async () => {
    try {
      const t = await navigator.clipboard.readText();
      ta.setRangeText(t, ta.selectionStart, ta.selectionEnd, "end");
      ta.oninput();
    } catch { toast("Paste with Ctrl+V (the browser blocked the button)"); }
  };
}

// ---------- Links ----------
function findUrls(text) {
  const re = /\b((?:https?:\/\/|www\.)[^\s<>"']+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[^\s<>"']*)?)/gi;
  return [...new Set((text.match(re) || []).map((u) => u.replace(/[.,);!?]+$/, "")))];
}
function linkEditor(box, n, save) {
  n.links = n.links || [];
  const draw = () => {
    box.innerHTML = n.links.filter((l) => l.url).map((l, i) => {
      const p = l.preview?.url === normalizeUrl(l.url) ? l.preview : null;
      return `<div class="linkcard" data-i="${i}">
        ${p?.imageFile ? `<img data-media="${esc(p.imageFile)}" alt="">` :
          `<img class="fav" src="https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(domainOf(l.url))}" alt="">`}
        <div class="grow">
          <div class="site">${esc((p?.siteName || domainOf(l.url)).toUpperCase())}</div>
          <a href="${esc(normalizeUrl(l.url))}" target="_blank" rel="noopener">${esc(p?.title || normalizeUrl(l.url))}</a>
          ${p?.description ? `<div class="muted small clamp3">${esc(p.description)}</div>` : ""}
        </div>
        <div class="col">
          <button class="icon" data-copy title="Copy">⧉</button>
          ${i > 0 ? `<button class="icon" data-up title="Move up">↑</button>` : ""}
          <button class="icon" data-del title="Remove">✕</button>
        </div>
      </div>`;
    }).join("") +
      `<div class="row"><input class="grow" data-new placeholder="Paste or type a link (several at once is fine)">
       <button data-add>Add</button></div>`;
    hydrateMedia(box);
    $$(".linkcard", box).forEach((c) => {
      const real = n.links.filter((l) => l.url);
      const l = real[+c.dataset.i];
      $("[data-copy]", c).onclick = async () => { await navigator.clipboard.writeText(normalizeUrl(l.url)); toast("Link copied"); };
      $("[data-del]", c).onclick = () => { n.links = n.links.filter((x) => x !== l); saveNote(n); draw(); };
      const up = $("[data-up]", c);
      if (up) up.onclick = () => {
        const i = n.links.indexOf(l);
        if (i > 0) { [n.links[i - 1], n.links[i]] = [n.links[i], n.links[i - 1]]; saveNote(n); draw(); }
      };
    });
    const input = $("[data-new]", box);
    const add = () => {
      const urls = findUrls(input.value);
      if (!urls.length) { toast("No link found"); return; }
      urls.forEach((u) => n.links.push({ id: uuid(), url: u }));
      if (!n.title && n.links.length === 1) n.title = domainOf(urls[0]);
      saveNote(n); draw();
      if (urls.length > 1) toast(`Added ${urls.length} links`);
    };
    $("[data-add]", box).onclick = add;
    input.onkeydown = (e) => { if (e.key === "Enter") add(); };
    const desc = document.createElement("div");
    box.appendChild(desc);
    descriptionField(desc, n, save, "Notes about these links");
  };
  draw();
}

// ---------- Photos, videos, audio, files ----------
function extOf(name, mime) {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name || "");
  if (m) return m[1].toLowerCase();
  return (mime || "").split("/")[1]?.split(/[;+]/)[0] || "bin";
}
function mediaEditor(box, n, save) {
  n.attachments = n.attachments || [];
  const draw = () => {
    const items = n.attachments;
    const grid = n.type === "IMAGE";
    box.innerHTML = `
      <label class="btn">＋ Add ${TYPES[n.type].label.toLowerCase()}
        <input type="file" multiple accept="${ACCEPT[n.type]}" hidden></label>
      <div class="${grid ? "gallery" : "files"}">
        ${items.map((a, i) => {
          const isImg = a.mime?.startsWith("image/"), isVid = a.mime?.startsWith("video/"), isAud = a.mime?.startsWith("audio/");
          const view = isImg ? `<img data-media="${esc(a.fileName)}" alt="${esc(a.name)}" data-view="${i}">`
            : isVid ? `<video data-media="${esc(a.fileName)}" controls preload="metadata"></video>`
            : isAud ? `<audio data-media="${esc(a.fileName)}" controls preload="metadata"></audio>` : `<span class="fileicon">📄</span>`;
          return `<div class="mitem" data-i="${i}">${view}
            <div class="mrow"><span class="grow small">${esc(a.name)}</span>
              <button class="icon" data-dl title="Download">⬇</button>
              <button class="icon" data-del title="Delete">🗑</button></div></div>`;
        }).join("")}
      </div>`;
    hydrateMedia(box);
    $("input[type=file]", box).onchange = async (e) => {
      for (const f of e.target.files) {
        const fileName = `${uuid()}.${extOf(f.name, f.type)}`;
        await dbPut("media", { blob: f, mime: f.type }, fileName);
        n.attachments.push({ fileName, name: f.name, mime: f.type || "application/octet-stream" });
      }
      await saveNote(n);
      draw();
    };
    $$(".mitem", box).forEach((el) => {
      const a = n.attachments[+el.dataset.i];
      $("[data-dl]", el).onclick = async () => {
        const url = await mediaUrl(a.fileName);
        if (!url) return toast("File missing");
        const link = Object.assign(document.createElement("a"), { href: url, download: a.name || a.fileName });
        link.click();
      };
      $("[data-del]", el).onclick = async () => {
        if (!confirm(`Delete “${a.name}”?`)) return;
        n.attachments = n.attachments.filter((x) => x !== a);
        await saveNote(n);
        await cleanupMedia();
        draw();
      };
      const img = $("img[data-view]", el);
      if (img) img.onclick = () => openViewer(n, +el.dataset.i);
    });
    const desc = document.createElement("div");
    box.appendChild(desc);
    descriptionField(desc, n, save);
  };
  draw();
}

/** Full-screen photo viewer with ← → arrows and swipe. */
async function openViewer(n, start) {
  const imgs = n.attachments.filter((a) => a.mime?.startsWith("image/"));
  let i = Math.max(0, imgs.indexOf(n.attachments[start]));
  const v = $("#viewer");
  const show = async () => {
    v.innerHTML = `<button class="vclose">✕</button><button class="vprev">‹</button><button class="vnext">›</button>
      <img src="${(await mediaUrl(imgs[i].fileName)) || ""}" alt=""><div class="vcount">${i + 1} / ${imgs.length}</div>`;
    $(".vclose", v).onclick = () => v.classList.remove("open");
    $(".vprev", v).onclick = () => { i = (i - 1 + imgs.length) % imgs.length; show(); };
    $(".vnext", v).onclick = () => { i = (i + 1) % imgs.length; show(); };
  };
  v.classList.add("open");
  await show();
  let x0 = null;
  v.ontouchstart = (e) => (x0 = e.touches[0].clientX);
  v.ontouchend = (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 50) { i = (i + (dx < 0 ? 1 : imgs.length - 1)) % imgs.length; show(); }
    x0 = null;
  };
}

// ---------- Types edited in the phone app ----------
function readOnlyView(n) {
  const note = `<div class="notice">📱 ${esc(TYPES[n.type]?.label || n.type)} notes are edited in the phone app. Changes there come here when you import a backup.</div>`;
  const desc = n.content ? `<p>${esc(n.content)}</p>` : "";
  switch (n.type) {
    case "FINANCE":
      return note + (n.debts || []).map((d) => `<div class="box"><b>${esc(d.name || d.kind)}</b>
        <div>${money(d.balance, n.currency)} left of ${money(d.original, n.currency)}</div>
        <div class="muted small">${money(d.monthly, n.currency)}/month · ${d.rate || 0}% · due day ${d.dueDay || "—"}</div></div>`).join("") + desc;
    case "COOKING": {
      const r = n.recipe || {};
      return note + `<h4>Ingredients</h4>` + (r.ingredients || []).map((i) => `<div class="row">
          ${(i.media || [])[0] ? `<img class="thumb" data-media="${esc(i.media[0].fileName)}" alt="">` : ""}
          <span>${esc([i.amount, i.name].filter(Boolean).join(" "))}</span></div>`).join("") +
        `<h4>Steps</h4>` + (r.steps || []).map((s, k) => `<div class="box"><b>${k + 1}.</b> ${esc(s.text)}
          <div class="gallery">${(s.media || []).map((m) => m.mime?.startsWith("video/")
            ? `<video data-media="${esc(m.fileName)}" controls preload="metadata"></video>`
            : `<img data-media="${esc(m.fileName)}" alt="">`).join("")}</div></div>`).join("") + desc;
    }
    case "EXPENSES":
      return note + `<table class="tbl"><tr><th>Date</th><th>Category</th><th>For</th><th>Amount</th></tr>` +
        [...(n.expenses || [])].sort((a, b) => b.date - a.date).map((e) => `<tr><td>${new Date(e.date).toLocaleDateString()}</td>
          <td>${esc(e.category)}</td><td>${esc(e.description)}</td><td>${money(e.amount, n.currency)}</td></tr>`).join("") + `</table>` + desc;
    case "REMINDER": {
      const r = n.reminder;
      return note + (r ? `<div class="big">⏰ ${esc(new Date(r.at).toLocaleString())}</div><p>${esc(r.repeat)}${r.done ? " · done" : ""}</p>` : "") + desc;
    }
    default:
      return note + `<pre class="plainpre">${esc(plainText(n))}</pre>`;
  }
}

// ======================= Import / export (same files as the phone app) =======================

async function exportBackup() {
  const files = [];
  const enc = new TextEncoder();
  files.push({ name: "backup-info.json", data: enc.encode(JSON.stringify({ app: "All Notes", format: 1, from: "web", createdAt: now(), notes: notes.length }, null, 2)) });
  files.push({ name: "notes.json", data: enc.encode(JSON.stringify(notes)) });
  for (const name of new Set(notes.flatMap(mediaFiles))) {
    const rec = await dbGet("media", name);
    if (rec) files.push({ name: "media/" + name, data: new Uint8Array(await rec.blob.arrayBuffer()) });
  }
  const blob = createZip(files);
  const d = new Date();
  const pad = (x) => String(x).padStart(2, "0");
  const name = `AllNotes-web-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.zip`;

  // Chrome/Edge: choose where to save (e.g. your Google Drive folder). Others: normal download.
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: "All Notes backup", accept: { "application/zip": [".zip"] } }] });
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
    } catch (e) {
      if (e.name === "AbortError") return;
      throw e;
    }
  } else {
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement("a"), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  await dbPut("meta", now(), "lastExport");
  updateExportBadge();
  toast(`Backup saved (${notes.length} notes)`);
}

async function importBackup(file, replaceAll) {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 2));
  let list, media = new Map();
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const entries = await readZip(buf);
    const json = entries.get("notes.json");
    if (!json) throw new Error("This isn't an All Notes backup");
    list = JSON.parse(new TextDecoder().decode(json));
    for (const [k, v] of entries) if (k.startsWith("media/")) media.set(k.slice(6), v);
  } else {
    list = JSON.parse(new TextDecoder().decode(buf));
  }
  if (!Array.isArray(list)) throw new Error("This isn't an All Notes backup");

  if (replaceAll) { await dbClear("notes"); await dbClear("media"); mediaUrls.clear(); notes = []; }
  const byId = new Map(notes.map((n) => [n.id, n]));
  let added = 0, updated = 0;
  for (const n of list) {
    if (!n || !n.id || !n.type) continue;
    const old = byId.get(n.id);
    if (!old) added++;
    else if ((n.updatedAt || 0) > (old.updatedAt || 0)) updated++;
    else continue; // the copy here is newer or the same
    await dbPut("notes", n);
    byId.set(n.id, n);
  }
  for (const [name, bytes] of media) {
    if (name.includes("/") || name.includes("..")) continue;
    if (!replaceAll && (await dbGet("media", name))) continue;
    const mime = guessMime(name);
    await dbPut("media", { blob: new Blob([bytes], { type: mime }), mime }, name);
  }
  await loadNotes();
  await cleanupMedia();
  renderList();
  updateExportBadge();
  toast(replaceAll ? `Restored ${list.length} notes` : `Merged: ${added} new, ${updated} updated`);
}

function guessMime(name) {
  const ext = name.split(".").pop().toLowerCase();
  return ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
    mp4: "video/mp4", webm: "video/webm", "3gp": "video/3gpp", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac",
    ogg: "audio/ogg", wav: "audio/wav", pdf: "application/pdf" })[ext] || "application/octet-stream";
}

async function updateExportBadge() {
  const last = (await dbGet("meta", "lastExport")) || 0;
  const changed = notes.filter((n) => (n.updatedAt || 0) > last).length;
  const b = $("#exportBadge");
  b.textContent = changed ? String(changed) : "";
  b.hidden = !changed;
  $("#btnExport").title = changed ? `${changed} notes changed since your last export` : "Export backup";
}

// ======================= Bookmarklet (save the page you're on) =======================

function bookmarkletCode() {
  const appUrl = location.origin + location.pathname;
  return `javascript:(()=>{const s=String(getSelection()).slice(0,1500);window.open('${appUrl}#clip?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title)+'&text='+encodeURIComponent(s),'allnotes-clip','width=460,height=560')})()`;
}

async function handleClip() {
  if (!location.hash.startsWith("#clip?")) return false;
  const p = new URLSearchParams(location.hash.slice(6));
  history.replaceState(null, "", location.pathname);
  const url = p.get("url") || "";
  if (!url) return false;
  const n = newNote("LINK", {
    title: (p.get("title") || "").trim() || domainOf(url),
    links: [{ id: uuid(), url }],
    content: (p.get("text") || "").trim(),
  });
  await saveNote(n);
  const box = $("#clipDone");
  box.innerHTML = `<div class="clip-ok">✅ Saved to All Notes</div><div class="muted">${esc(n.title)}</div>
    <div class="row"><button data-open>Open note</button><button data-close>Close</button></div>`;
  box.classList.add("open");
  $("[data-open]", box).onclick = () => { box.classList.remove("open"); openEditor(n.id); };
  $("[data-close]", box).onclick = () => (window.name === "allnotes-clip" ? window.close() : box.classList.remove("open"));
  if (window.name === "allnotes-clip") setTimeout(() => window.close(), 2500);
  return true;
}

function openHelp() {
  const h = $("#help");
  const installed = document.documentElement.dataset.allnotesClipper === "1";
  $("#clipperState").textContent = installed ? "✅ The clipper is installed in this browser." : "";
  $("#bmLink").href = bookmarkletCode();
  $("#bmCode").value = bookmarkletCode();
  h.classList.add("open");
}

// ======================= Clips from the Chrome extension =======================

/** Saves one clip from the "All Notes Clipper" extension as a note. */
async function saveClip(c) {
  const title = (c.title || "").trim();
  const extra = { createdAt: c.createdAt || now() };
  let n;
  if (c.kind === "selection") {
    n = newNote("TEXT", { ...extra, title: title || "Clip from " + domainOf(c.url), content: `${c.text || ""}\n\n— ${c.url}` });
  } else if (c.kind === "image" && c.image?.dataUrl) {
    const blob = await (await fetch(c.image.dataUrl)).blob();
    const mime = c.image.mime || blob.type || "image/jpeg";
    const fileName = `${uuid()}.${extOf(c.image.name, mime)}`;
    await dbPut("media", { blob, mime }, fileName);
    n = newNote("IMAGE", {
      ...extra,
      title: title || "Image",
      attachments: [{ fileName, name: c.image.name || fileName, mime }],
      content: c.url ? `From ${c.url}` : "",
    });
  } else {
    // "page" or "link"
    const from = c.kind === "link" && c.fromUrl ? `From: ${c.fromTitle || c.fromUrl}\n${c.fromUrl}` : "";
    n = newNote("LINK", {
      ...extra,
      title: title || domainOf(c.url),
      links: [{ id: uuid(), url: c.url }],
      content: c.text || from,
    });
  }
  await saveNote(n);
  return n;
}

/** Receives waiting clips, saves each one once, and tells the extension which were saved. */
async function receiveClips(clips) {
  const seen = new Set((await dbGet("meta", "clipIds")) || []);
  const done = [];
  let added = 0;
  for (const c of clips || []) {
    if (!c?.id) continue;
    if (!seen.has(c.id)) {
      try {
        await saveClip(c);
        added++;
        seen.add(c.id);
      } catch (e) {
        continue; // keep it in the extension's queue and try again later
      }
    }
    done.push(c.id);
  }
  await dbPut("meta", [...seen].slice(-500), "clipIds");
  if (added) toast(added === 1 ? "Saved from the clipper" : `Saved ${added} clips from the clipper`);
  window.postMessage({ type: "allnotes-ext-ack", ids: done }, location.origin);
}

window.addEventListener("message", (e) => {
  if (e.source !== window || e.origin !== location.origin || e.data?.type !== "allnotes-ext-clips") return;
  receiveClips(e.data.clips);
});

// ======================= Start =======================

function applyTheme() {
  const pref = localStorage.getItem("theme") || "auto";
  document.documentElement.dataset.theme = isDark() ? "dark" : "light";
  $("#btnTheme").textContent = { auto: "🌓", light: "☀️", dark: "🌙" }[pref];
  $("#btnTheme").title = `Theme: ${pref}`;
}

async function start() {
  db = await openDb();
  await loadNotes();
  applyTheme();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { applyTheme(); renderList(); });
  renderList();
  updateExportBadge();

  $("#search").addEventListener("input", (e) => { query = e.target.value.trim(); renderList(); });
  $("#chips").addEventListener("click", (e) => {
    const c = e.target.closest("[data-filter]");
    if (c) { filter = c.dataset.filter || null; renderList(); }
  });
  $("#grid").addEventListener("click", (e) => {
    const c = e.target.closest(".card");
    if (c) openEditor(c.dataset.id);
  });

  // New note menu
  $("#newMenu").innerHTML = WEB_EDITABLE.map((k) =>
    `<button data-type="${k}"><span class="big">${TYPES[k].icon}</span>${TYPES[k].label}<small>${TYPES[k].hint}</small></button>`).join("");
  $("#btnNew").onclick = () => $("#newMenu").classList.toggle("open");
  $("#newMenu").onclick = async (e) => {
    const b = e.target.closest("[data-type]");
    if (!b) return;
    $("#newMenu").classList.remove("open");
    const n = newNote(b.dataset.type);
    await saveNote(n);
    openEditor(n.id);
  };

  $("#btnExport").onclick = () => exportBackup().catch((e) => toast("Export failed: " + e.message));
  $("#btnImport").onclick = () => $("#importFile").click();
  $("#importFile").onchange = (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const dlg = $("#importDialog");
    dlg.classList.add("open");
    dlg.onclick = (ev) => {
      const choice = ev.target.closest("[data-choice]")?.dataset.choice;
      if (!choice && ev.target !== dlg) return;
      dlg.classList.remove("open");
      if (!choice || choice === "cancel") return;
      if (choice === "replace" && !confirm("Replace ALL notes in this browser with this backup?")) return;
      importBackup(f, choice === "replace").catch((err) => toast("Import failed: " + err.message));
    };
  };
  $("#btnHelp").onclick = openHelp;
  $$("#help [data-close]").forEach((b) => (b.onclick = () => $("#help").classList.remove("open")));
  $("#copyBm").onclick = async () => { await navigator.clipboard.writeText(bookmarkletCode()); toast("Bookmarklet code copied"); };
  $("#btnTheme").onclick = () => {
    const order = ["auto", "light", "dark"];
    const cur = localStorage.getItem("theme") || "auto";
    localStorage.setItem("theme", order[(order.indexOf(cur) + 1) % 3]);
    applyTheme();
    renderList();
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if ($("#viewer").classList.contains("open")) $("#viewer").classList.remove("open");
      else if (editingId) closeEditor();
      else $("#help").classList.remove("open");
    }
  });
  window.addEventListener("hashchange", handleClip);
  await handleClip();

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});

  // Let the Chrome extension know the app is ready to receive clips.
  document.documentElement.dataset.allnotesReady = "1";
  window.postMessage({ type: "allnotes-app-ready" }, location.origin);
}

start().catch((e) => {
  document.body.innerHTML = `<p style="padding:24px">All Notes couldn't start: ${esc(e.message)}</p>`;
});

// For tests in the browser console.
window.__allnotes = { richHtml, adjustSpans, toggleFormat, importBackup, exportBackup, notes: () => notes };
