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
/** Types you can create and fully edit on the web (all of them, same as the phone app). */
const WEB_EDITABLE = ["TEXT", "CHECKLIST", "CODE", "LINK", "IMAGE", "VIDEO", "AUDIO", "FILE", "FINANCE", "COOKING", "EXPENSES", "REMINDER"];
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
    !(n.debts || []).length && !(n.expenses || []).length &&
    !(n.recipe?.ingredients || []).some((i) => i.name?.trim() || i.amount?.trim() || (i.media || []).length) &&
    !(n.recipe?.steps || []).some((x) => x.text?.trim() || (x.media || []).length);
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
  postNotesIndex();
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
    FINANCE: financeEditor, EXPENSES: expensesEditor, COOKING: cookingEditor,
    REMINDER: (b, x, sv) => {
      const top = document.createElement("div"), desc = document.createElement("div");
      b.append(top, desc);
      reminderEditor(top, x);
      descriptionField(desc, x, sv, "Details (optional)");
    },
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
  const prefs = (() => { try { return JSON.parse(localStorage.getItem("codePrefs") || "{}"); } catch { return {}; } })();
  let wrap = !!prefs.wrap, size = prefs.size || 13, full = false;
  const savePrefs = () => { try { localStorage.setItem("codePrefs", JSON.stringify({ wrap, size })); } catch { /* private mode */ } };
  box.innerHTML = `
    <div class="code-tools">
      <select data-lang><option value="">Language…</option>${CODE_LANGUAGES.map((l) =>
        `<option ${l.toLowerCase() === (n.language || "").toLowerCase() ? "selected" : ""}>${l}</option>`).join("")}</select>
      <span class="grow"></span>
      <button data-paste title="Paste">📋 Paste</button>
      <button data-copy title="Copy all">⧉ Copy all</button>
      <button class="icon" data-more title="More">⋮</button>
    </div>
    <div class="code-wrap">
      <div class="code-gutter" aria-hidden="true"></div>
      <div class="code-area">
        <pre class="code-hl" aria-hidden="true"></pre>
        <textarea class="code-input" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="Type or paste code here…"></textarea>
      </div>
      <button class="code-exit" data-exitfull title="Exit full screen (Esc)">✕</button>
    </div>
    <div class="small muted code-status"></div>`;
  const ta = $(".code-input", box), hl = $(".code-hl", box), gutter = $(".code-gutter", box), wrapEl = $(".code-wrap", box);
  ta.value = n.content || "";

  const apply = () => {
    wrapEl.classList.toggle("wrap", wrap);
    wrapEl.classList.toggle("full", full);
    wrapEl.style.setProperty("--code-size", size + "px");
  };
  const render = () => {
    const text = ta.value;
    hl.innerHTML = highlightCode(text, n.language || "") + "\n";
    const lines = text.split("\n").length;
    if (gutter.childElementCount !== lines) gutter.textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n");
    gutter.style.display = wrap ? "none" : "";
    $(".code-status", box).textContent = `${lines} ${lines === 1 ? "line" : "lines"} · ${text.length.toLocaleString()} characters`;
    syncScroll();
  };
  const syncScroll = () => {
    hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft;
    gutter.scrollTop = ta.scrollTop;
  };
  const changed = () => { n.content = ta.value; save(); render(); };
  ta.oninput = changed;
  ta.onscroll = syncScroll;
  ta.onkeydown = (e) => {
    if (e.key === "Escape" && full) { e.stopPropagation(); full = false; apply(); return; }
    if (e.key === "Tab") {
      e.preventDefault();
      const s = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
      if (s !== en && v.slice(s, en).includes("\n")) {
        // Indent or (with Shift) outdent every selected line.
        const ls = v.lastIndexOf("\n", s - 1) + 1;
        const block = v.slice(ls, en);
        const out = e.shiftKey ? block.replace(/^( {1,2}|\t)/gm, "") : block.replace(/^/gm, "  ");
        ta.setRangeText(out, ls, en, "select");
      } else if (e.shiftKey) {
        const ls = v.lastIndexOf("\n", s - 1) + 1;
        if (v.startsWith("  ", ls)) ta.setRangeText("", ls, ls + 2, "end");
      } else {
        ta.setRangeText("  ", s, en, "end");
      }
      changed();
    } else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      // Keep the indentation of the line above (and indent after { or :).
      e.preventDefault();
      const s = ta.selectionStart, v = ta.value;
      const line = v.slice(v.lastIndexOf("\n", s - 1) + 1, s);
      let indent = /^[ \t]*/.exec(line)[0];
      if (/[{[(:]\s*$/.test(line)) indent += "  ";
      ta.setRangeText("\n" + indent, s, ta.selectionEnd, "end");
      changed();
    }
  };
  const setLang = (l) => {
    n.language = l;
    $("[data-lang]", box).value = l;
    saveNote(n);
    render();
  };
  $("[data-lang]", box).onchange = (e) => setLang(e.target.value);
  $("[data-exitfull]", box).onclick = () => { full = false; apply(); };
  $("[data-copy]", box).onclick = async () => { await navigator.clipboard.writeText(ta.value); toast("Code copied"); };
  $("[data-paste]", box).onclick = async () => {
    try {
      const t = await navigator.clipboard.readText();
      ta.setRangeText(t, ta.selectionStart, ta.selectionEnd, "end");
      changed();
      if (!n.language) { const g = detectLanguage(ta.value); if (g) { setLang(g); toast("Looks like " + g); } }
    } catch { toast("Paste with Ctrl+V (the browser blocked the button)"); }
  };
  ta.addEventListener("paste", () => setTimeout(() => {
    if (!n.language) { const g = detectLanguage(ta.value); if (g) { setLang(g); toast("Looks like " + g); } }
  }, 0));
  $("[data-more]", box).onclick = (e) => popMenu(e.currentTarget, [
    { label: (wrap ? "✓ " : "") + "Wrap long lines", run: () => { wrap = !wrap; savePrefs(); apply(); render(); } },
    { label: "A+ Bigger text", run: () => { size = Math.min(24, size + 1); savePrefs(); apply(); } },
    { label: "A− Smaller text", run: () => { size = Math.max(9, size - 1); savePrefs(); apply(); } },
    { label: (full ? "✓ " : "") + "Full screen", run: () => { full = !full; apply(); ta.focus(); } },
    { label: "🔎 Detect language", run: () => {
      const g = detectLanguage(ta.value);
      if (g) { setLang(g); toast("Looks like " + g); } else toast("Couldn't tell. Pick it from the list.");
    } },
    { label: "📂 Open code file…", run: () => {
      const inp = Object.assign(document.createElement("input"), { type: "file" });
      inp.onchange = async () => {
        const f = inp.files[0];
        if (!f) return;
        if (f.size > 2_000_000) return toast("That file is too big for a code note (2 MB max)");
        if (ta.value.trim() && !confirm(`Replace the code with ${f.name}?`)) return;
        ta.value = await f.text();
        if (!n.title) { n.title = f.name; const t = $(".ed-body .title"); if (t) t.value = f.name; }
        changed();
        setLang(languageForFileName(f.name) || detectLanguage(ta.value) || n.language || "");
      };
      inp.click();
    } },
    { label: "💾 Save as file…", run: () => {
      const ext = extensionFor(n.language);
      const base = (n.title || "code").replace(/[\\/:*?"<>|]+/g, "_").replace(new RegExp("\\." + ext + "$", "i"), "");
      const url = URL.createObjectURL(new Blob([ta.value], { type: "text/plain" }));
      Object.assign(document.createElement("a"), { href: url, download: `${base}.${ext}` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } },
    { label: "🗑 Clear code", danger: true, run: () => {
      if (!ta.value || !confirm("Clear all the code in this note?")) return;
      ta.select();
      document.execCommand("insertText", false, ""); // keeps Ctrl+Z working
      if (ta.value) ta.value = "";
      changed();
    } },
  ]);
  apply();
  render();
}

// ---------- Code colors (same rules as the app) ----------
const HL_COLORS = ["", "kw", "str", "com", "num", "attr", "fn"];
const [KW, STR, COM, NUM, ATTR, FN] = [1, 2, 3, 4, 5, 6];
const HL_LIMIT = 80000;
const RX = {
  keywords: /\b(abstract|and|as|async|await|break|case|catch|class|const|continue|def|default|del|do|elif|else|enum|export|extends|false|final|finally|for|from|fun|func|function|if|impl|implements|import|in|instanceof|interface|is|lambda|let|match|mut|new|nil|None|not|null|undefined|object|of|or|override|package|pass|private|protected|public|pub|raise|return|self|static|struct|super|switch|this|throw|throws|true|True|False|try|type|typeof|val|var|void|when|where|while|with|yield|int|float|double|long|char|boolean|bool|string|String|echo|then|fi|done|esac|end|local|require|module|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|CREATE|TABLE|VALUES|INTO|JOIN|LEFT|RIGHT|INNER|ON|GROUP|BY|ORDER|LIMIT|AND|OR|NOT|NULL|AS|SET|DROP|ALTER|INDEX|PRIMARY|KEY|DISTINCT|COUNT)\b/g,
  number: /\b(0x[0-9a-fA-F]+|\d+(\.\d+)?[fFLl]?)\b/g,
  string: /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g,
  call: /\b[A-Za-z_]\w*(?=\s*\()/g,
  slashComment: /\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
  blockComment: /\/\*[\s\S]*?\*\//g,
  hashComment: /#[^\n]*/g,
  dashComment: /--[^\n]*/g,
  markupComment: /<!--[\s\S]*?-->/g,
  markupTag: /<\/?[A-Za-z][\w:.-]*|\/?>|<\?[\w-]*|\?>|<!DOCTYPE[^>]*>/gi,
  markupAttr: /(?<=\s)[A-Za-z_:@][\w:.-]*(?=\s*=)/g,
  entity: /&[#\w]+;/g,
  script: /<script\b[^>]*>([\s\S]*?)<\/script>/gi,
  style: /<style\b[^>]*>([\s\S]*?)<\/style>/gi,
  cssProp: /(?<=[{;\s])-{0,2}[a-zA-Z][\w-]*(?=\s*:[^:{]*[;}\n])/g,
  cssAt: /@[\w-]+/g,
  cssHex: /#[0-9a-fA-F]{3,8}\b/g,
  cssNum: /-?\b\d+(\.\d+)?(px|em|rem|vh|vw|%|s|ms|deg|fr|pt)?\b/g,
  cssSelector: /^[^{}\n@/][^{}\n]*(?=\{)/gm,
  jsonKey: /"(?:\\.|[^"\\\n])*"(?=\s*:)/g,
  jsonLit: /\b(true|false|null)\b/g,
  mdHeading: /^#{1,6} .*$/gm,
  mdEmph: /\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`/g,
  mdLink: /\[[^\]\n]*]\([^)\n]*\)/g,
  mdList: /^\s*([-*+]|\d+\.) /gm,
};

function highlightCode(code, language) {
  if (!code) return "";
  if (code.length > HL_LIMIT) return esc(code);
  const marks = new Uint8Array(code.length);
  const paint = (re, color, start = 0, end = code.length) => {
    if (start >= end) return;
    const part = code.slice(start, end);
    re.lastIndex = 0;
    for (const m of part.matchAll(re)) marks.fill(color, start + m.index, start + m.index + m[0].length);
  };
  const generic = (lang, s = 0, e = code.length) => {
    paint(RX.number, NUM, s, e);
    paint(RX.call, FN, s, e);
    paint(RX.keywords, KW, s, e);
    paint(RX.string, STR, s, e);
    if (["python", "bash", "ruby", "yaml", "r", "shell"].includes(lang)) paint(RX.hashComment, COM, s, e);
    else if (lang === "sql" || lang === "lua") paint(RX.dashComment, COM, s, e);
    else if (lang === "php") { paint(RX.slashComment, COM, s, e); paint(RX.hashComment, COM, s, e); }
    else paint(RX.slashComment, COM, s, e);
  };
  const css = (s = 0, e = code.length) => {
    paint(RX.cssSelector, FN, s, e);
    paint(RX.cssNum, NUM, s, e);
    paint(RX.cssHex, NUM, s, e);
    paint(RX.cssProp, ATTR, s, e);
    paint(RX.cssAt, KW, s, e);
    paint(RX.string, STR, s, e);
    paint(RX.blockComment, COM, s, e);
  };
  const markup = (isHtml) => {
    paint(RX.markupTag, KW);
    paint(RX.markupAttr, ATTR);
    paint(RX.string, STR);
    paint(RX.entity, NUM);
    if (isHtml) {
      for (const m of code.matchAll(RX.style)) { const s = m.index + m[0].indexOf(m[1], m[0].indexOf(">")); css(s, s + m[1].length); }
      for (const m of code.matchAll(RX.script)) { const s = m.index + m[0].indexOf(m[1], m[0].indexOf(">")); generic("javascript", s, s + m[1].length); }
    }
    paint(RX.markupComment, COM);
  };
  const lang = (language || "").toLowerCase();
  if (lang === "html" || lang === "php") { if (lang === "php") generic("php"); markup(true); }
  else if (lang === "xml" || lang === "svg") markup(false);
  else if (lang === "css") css();
  else if (lang === "json") { paint(RX.number, NUM); paint(RX.jsonLit, KW); paint(RX.string, STR); paint(RX.jsonKey, ATTR); }
  else if (lang === "markdown") { paint(RX.mdList, NUM); paint(RX.mdLink, ATTR); paint(RX.mdEmph, STR); paint(RX.mdHeading, KW); }
  else generic(lang);
  let out = "", i = 0;
  while (i < code.length) {
    const c = marks[i];
    let j = i + 1;
    while (j < code.length && marks[j] === c) j++;
    const piece = esc(code.slice(i, j));
    out += c ? `<span class="hl-${HL_COLORS[c]}">${piece}</span>` : piece;
    i = j;
  }
  return out;
}

const CODE_EXT = { Kotlin: "kt", Java: "java", Python: "py", JavaScript: "js", TypeScript: "ts", HTML: "html", CSS: "css", XML: "xml",
  SQL: "sql", Bash: "sh", JSON: "json", C: "c", "C++": "cpp", "C#": "cs", Go: "go", Rust: "rs", PHP: "php", Dart: "dart",
  Swift: "swift", Ruby: "rb", Lua: "lua", YAML: "yaml", Markdown: "md" };
const extensionFor = (lang) => Object.entries(CODE_EXT).find(([k]) => k.toLowerCase() === (lang || "").toLowerCase())?.[1] || "txt";
function languageForFileName(name) {
  const ext = (name.split(".").pop() || "").toLowerCase();
  const alias = { htm: "HTML", kts: "Kotlin", mjs: "JavaScript", jsx: "JavaScript", tsx: "TypeScript", yml: "YAML", svg: "XML", h: "C", hpp: "C++", zsh: "Bash" };
  return alias[ext] || Object.entries(CODE_EXT).find(([, v]) => v === ext)?.[0] || null;
}
/** Guesses the language of some code (same rules as the app). */
function detectLanguage(code) {
  const t = code.trimStart();
  if (!t) return null;
  const has = (p, i) => new RegExp(p, i ? "im" : "m").test(code);
  if (t.startsWith("<?php")) return "PHP";
  if (t.startsWith("<?xml") || t.startsWith("<svg")) return "XML";
  if (has("<!DOCTYPE html|<html|<(div|span|body|head|p|a|script|style|button|img|ul|li|h[1-6])\\b", true)) return "HTML";
  if (t.startsWith("<")) return "XML";
  if (t.startsWith("{") || t.startsWith("[")) { try { JSON.parse(t); return "JSON"; } catch { /* not JSON */ } }
  if (t.startsWith("#!/bin/") || t.startsWith("#!/usr/bin/env bash")) return "Bash";
  if (has("^\\s*(SELECT|INSERT|UPDATE|CREATE|DELETE)\\b[\\s\\S]*\\b(FROM|INTO|TABLE|SET)\\b", true)) return "SQL";
  if (has("^\\s*[.#@]?[\\w-][\\w\\s.#:>,\\[\\]=\"'()-]*\\{[^}]*\\b[\\w-]+\\s*:[^;]+;") && !has("\\b(function|const|let|var)\\b")) return "CSS";
  if (has("^\\s*fun\\s+\\w+\\(|^\\s*(val|var)\\s+\\w+\\s*[:=]")) return "Kotlin";
  if (has("^\\s*def\\s+\\w+\\(.*\\)\\s*:|^\\s*(from\\s+\\w+\\s+)?import\\s+\\w+\\s*$|^\\s*print\\(")) return "Python";
  if (has("^\\s*package\\s+main|\\bfunc\\s+\\w+\\(")) return "Go";
  if (has("\\bfn\\s+\\w+\\(|\\blet\\s+mut\\b")) return "Rust";
  if (has("^\\s*#include\\s*<")) return has("std::|cout|class\\s+\\w+") ? "C++" : "C";
  if (has("\\busing\\s+System|\\bnamespace\\s+\\w+")) return "C#";
  if (has("public\\s+(static\\s+)?(class|void)|System\\.out\\.")) return "Java";
  if (has(":\\s*(string|number|boolean)\\b|\\binterface\\s+\\w+\\s*\\{") && has("\\b(const|let|function)\\b")) return "TypeScript";
  if (has("\\b(function|const|let|var)\\b|=>|console\\.log|document\\.")) return "JavaScript";
  if (has("^#{1,6} \\w")) return "Markdown";
  if (has("^\\s*[\\w-]+:\\s+\\S") && !t.includes("{")) return "YAML";
  return null;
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
        <button class="icon" data-more title="More">⋮</button>
      </div>`;
    }).join("") +
      (n.links.filter((l) => l.url).length > 1 ? `<div class="row end"><button data-copyall>⧉ Copy all links</button></div>` : "") +
      `<div class="row"><input class="grow" data-new placeholder="Paste or type a link (several at once is fine)">
       <button data-add>Add</button></div>`;
    hydrateMedia(box);
    $$(".linkcard", box).forEach((c) => {
      const real = n.links.filter((l) => l.url);
      const l = real[+c.dataset.i];
      const move = (d) => {
        const i = n.links.indexOf(l), j = i + d;
        if (j < 0 || j >= n.links.length) return;
        [n.links[i], n.links[j]] = [n.links[j], n.links[i]];
        saveNote(n); draw();
      };
      const idx = real.indexOf(l);
      $("[data-more]", c).onclick = (e) => popMenu(e.currentTarget, [
        { label: "↗ Open", run: () => open(normalizeUrl(l.url), "_blank", "noopener") },
        { label: "⧉ Copy link", run: async () => { await navigator.clipboard.writeText(normalizeUrl(l.url)); toast("Link copied"); } },
        { label: "✏️ Edit link", run: () => {
          const v = prompt("Link", l.url);
          if (v == null || !v.trim()) return;
          const u = findUrls(v)[0] || v.trim();
          if (u !== l.url) { l.url = u; delete l.preview; saveNote(n); draw(); }
        } },
        ...(idx > 0 ? [{ label: "↑ Move up", run: () => move(-1) }] : []),
        ...(idx < real.length - 1 ? [{ label: "↓ Move down", run: () => move(1) }] : []),
        { label: "✕ Remove", danger: true, run: () => {
          if (!confirm("Remove this link from the note?")) return;
          n.links = n.links.filter((x) => x !== l); saveNote(n); draw();
        } },
      ]);
    });
    $("[data-copyall]", box)?.addEventListener("click", async () => {
      await navigator.clipboard.writeText(n.links.filter((l) => l.url).map((l) => normalizeUrl(l.url)).join("\n"));
      toast("All links copied");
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

/** A small ⋮ menu next to `anchor`. items: [{label, danger?, run}] */
function popMenu(anchor, items) {
  document.querySelector(".popmenu")?.remove();
  const m = document.createElement("div");
  m.className = "popmenu";
  m.innerHTML = items.map((it, i) => `<button data-i="${i}" class="${it.danger ? "danger" : ""}">${esc(it.label)}</button>`).join("");
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + "px";
  m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + "px";
  const close = () => { m.remove(); document.removeEventListener("pointerdown", outside, true); };
  const outside = (e) => { if (!m.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
  m.onclick = (e) => {
    const b = e.target.closest("[data-i]");
    if (!b) return;
    close();
    items[+b.dataset.i].run();
  };
}

const trackTitle = (a) => (a.name || a.fileName).replace(/\.[a-z0-9]{1,5}$/i, "");

async function downloadAttachment(a) {
  const url = await mediaUrl(a.fileName);
  if (!url) return toast("File missing");
  Object.assign(document.createElement("a"), { href: url, download: a.name || a.fileName }).click();
}

/** The ⋮ menu every photo, video, song and file has (like the app). */
function attachmentMenu(anchor, n, a, redraw, extra = []) {
  const list = n.attachments;
  const i = list.indexOf(a);
  const move = async (to) => {
    list.splice(i, 1);
    list.splice(to, 0, a);
    await saveNote(n);
    redraw();
  };
  popMenu(anchor, [
    ...extra,
    { label: "⬇ Download", run: () => downloadAttachment(a) },
    { label: "↗ Open in new tab", run: async () => { const u = await mediaUrl(a.fileName); if (u) open(u, "_blank"); } },
    { label: "✏️ Rename", run: async () => {
      const v = prompt("Name", trackTitle(a));
      if (v == null || !v.trim()) return;
      const ext = /\.[a-z0-9]{1,5}$/i.exec(a.name || "")?.[0] || "";
      a.name = v.trim() + (v.trim().toLowerCase().endsWith(ext.toLowerCase()) ? "" : ext);
      await saveNote(n);
      redraw();
      Player.refreshTitles(n);
    } },
    ...(i > 0 ? [{ label: "↑ Move up", run: () => move(i - 1) }, { label: "⤒ Move to top", run: () => move(0) }] : []),
    ...(i < list.length - 1 ? [{ label: "↓ Move down", run: () => move(i + 1) }] : []),
    { label: "🗑 Delete", danger: true, run: async () => {
      if (!confirm(`Delete “${a.name || a.fileName}”? It is removed from All Notes in this browser.`)) return;
      n.attachments = n.attachments.filter((x) => x !== a);
      Player.fileRemoved(a.fileName);
      await saveNote(n);
      await cleanupMedia();
      redraw();
    } },
  ]);
}

async function addFiles(n, files) {
  for (const f of files) {
    const fileName = `${uuid()}.${extOf(f.name, f.type)}`;
    await dbPut("media", { blob: f, mime: f.type }, fileName);
    n.attachments.push({ fileName, name: f.name, mime: f.type || "application/octet-stream" });
  }
  await saveNote(n);
}

function mediaEditor(box, n, save) {
  n.attachments = n.attachments || [];
  if (n.type === "AUDIO") return audioEditor(box, n, save);
  const draw = () => {
    const items = n.attachments;
    const grid = n.type === "IMAGE";
    box.innerHTML = `
      <label class="btn">＋ Add ${TYPES[n.type].label.toLowerCase()}
        <input type="file" multiple accept="${ACCEPT[n.type]}" hidden></label>
      ${items.length ? "" : `<p class="muted">${n.type === "IMAGE" ? "No photos yet. Add some and they show as a gallery." : n.type === "VIDEO" ? "No videos yet. They play right here in the note." : "No files yet."}</p>`}
      <div class="${grid ? "gallery" : "files"}">
        ${items.map((a, i) => {
          const isImg = a.mime?.startsWith("image/"), isVid = a.mime?.startsWith("video/"), isAud = a.mime?.startsWith("audio/");
          const view = isImg ? `<img data-media="${esc(a.fileName)}" alt="${esc(a.name)}" data-view="${i}">`
            : isVid ? `<video data-media="${esc(a.fileName)}" controls preload="metadata" playsinline></video>`
            : isAud ? `<audio data-media="${esc(a.fileName)}" controls preload="metadata"></audio>` : `<span class="fileicon">📄</span>`;
          return `<div class="mitem" data-i="${i}">${view}
            <div class="mrow"><span class="grow small mname">${esc(a.name || a.fileName)}</span>
              <button class="icon" data-more title="More">⋮</button></div></div>`;
        }).join("")}
      </div>`;
    hydrateMedia(box);
    $("input[type=file]", box).onchange = async (e) => { await addFiles(n, e.target.files); draw(); };
    $$(".mitem", box).forEach((el) => {
      const a = n.attachments[+el.dataset.i];
      $("[data-more]", el).onclick = (e) => attachmentMenu(e.currentTarget, n, a, draw,
        a.mime?.startsWith("image/") ? [{ label: "🔍 View full screen", run: () => openViewer(n, +el.dataset.i) }] : []);
      const img = $("img[data-view]", el);
      if (img) img.onclick = () => openViewer(n, +el.dataset.i);
    });
    const desc = document.createElement("div");
    box.appendChild(desc);
    descriptionField(desc, n, save);
  };
  draw();
}

// ---------- Audio: one player for the whole page, like the app ----------

const fmtMs = (s) => {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${pad2(m)}:${pad2(x)}` : `${m}:${pad2(x)}`;
};
const fmtLong = (s) => {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} hr ${m} min` : `${Math.max(1, m)} min`;
};
const durations = new Map(); // fileName → seconds

async function loadDuration(fileName) {
  if (durations.has(fileName)) return durations.get(fileName);
  const url = await mediaUrl(fileName);
  if (!url) return 0;
  return new Promise((resolve) => {
    const a = new Audio();
    a.preload = "metadata";
    a.onloadedmetadata = () => { durations.set(fileName, isFinite(a.duration) ? a.duration : 0); resolve(durations.get(fileName)); };
    a.onerror = () => { durations.set(fileName, 0); resolve(0); };
    a.src = url;
  });
}

const Player = {
  audio: new Audio(),
  noteId: null,
  queue: [], // [{fileName, title}]
  order: [], // play order (indexes into queue)
  pos: -1, // position in order
  shuffle: localStorage.getItem("shuffle") === "1",
  repeat: localStorage.getItem("repeat") || "OFF", // OFF, ALL, ONE
  get current() { return this.pos >= 0 ? this.queue[this.order[this.pos]] : null; },
  get playing() { return !!this.current && !this.audio.paused; },

  async playList(n, start = 0) {
    const tracks = (n.attachments || []).filter((a) => a.mime?.startsWith("audio/"));
    if (!tracks.length) return;
    this.noteId = n.id;
    this.noteTitle = n.title || "Playlist";
    this.queue = tracks.map((a) => ({ fileName: a.fileName, title: trackTitle(a) }));
    this.makeOrder(start);
    await this.start();
  },
  makeOrder(start) {
    const idx = this.queue.map((_, i) => i);
    if (this.shuffle) {
      const rest = idx.filter((i) => i !== start);
      for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      this.order = [start, ...rest];
      this.pos = 0;
    } else {
      this.order = idx;
      this.pos = start;
    }
  },
  async start() {
    const t = this.current;
    if (!t) return;
    const url = await mediaUrl(t.fileName);
    if (!url) { toast("File missing"); return this.next(); }
    this.audio.src = url;
    try { await this.audio.play(); } catch { /* the browser needs a click first */ }
    this.updateSession();
    this.emit();
  },
  toggle() {
    if (!this.current) return;
    if (this.audio.paused) this.audio.play().catch(() => {}); else this.audio.pause();
  },
  next(fromUser = true) {
    if (!this.current) return;
    if (!fromUser && this.repeat === "ONE") { this.audio.currentTime = 0; this.audio.play().catch(() => {}); return; }
    if (this.pos < this.order.length - 1) { this.pos++; return this.start(); }
    // At the end of the playlist.
    if (this.repeat === "ALL" || fromUser) {
      if (this.shuffle) this.makeOrder(Math.floor(Math.random() * this.queue.length));
      else this.pos = 0;
      return this.start();
    }
    this.stop();
  },
  previous() {
    if (!this.current) return;
    if (this.audio.currentTime > 3 || this.pos === 0) { this.audio.currentTime = 0; return; }
    this.pos--;
    this.start();
  },
  seek(s) { if (this.current) this.audio.currentTime = s; },
  stop() {
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.pos = -1;
    this.queue = []; this.order = []; this.noteId = null;
    if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
    this.emit();
  },
  toggleShuffle() {
    this.shuffle = !this.shuffle;
    localStorage.setItem("shuffle", this.shuffle ? "1" : "0");
    if (this.current) {
      const cur = this.order[this.pos];
      this.makeOrder(cur);
    }
    this.emit();
  },
  cycleRepeat() {
    this.repeat = { OFF: "ALL", ALL: "ONE", ONE: "OFF" }[this.repeat];
    localStorage.setItem("repeat", this.repeat);
    this.emit();
  },
  fileRemoved(fileName) {
    if (this.current?.fileName === fileName) this.stop();
    else {
      const qi = this.queue.findIndex((t) => t.fileName === fileName);
      if (qi < 0) return;
      const curQ = this.order[this.pos];
      this.queue.splice(qi, 1);
      this.order = this.order.filter((i) => i !== qi).map((i) => (i > qi ? i - 1 : i));
      this.pos = this.order.indexOf(curQ > qi ? curQ - 1 : curQ);
      this.emit();
    }
  },
  refreshTitles(n) {
    if (n.id !== this.noteId) return;
    for (const t of this.queue) {
      const a = n.attachments.find((x) => x.fileName === t.fileName);
      if (a) t.title = trackTitle(a);
    }
    this.noteTitle = n.title || "Playlist";
    this.updateSession();
    this.emit();
  },
  updateSession() {
    if (!("mediaSession" in navigator) || !this.current) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: this.current.title, artist: this.noteTitle, album: "All Notes" });
  },
  listeners: new Set(),
  emit() { this.listeners.forEach((f) => f()); },
};

Player.audio.addEventListener("ended", () => Player.next(false));
["play", "pause"].forEach((ev) => Player.audio.addEventListener(ev, () => Player.emit()));
Player.audio.addEventListener("loadedmetadata", () => {
  if (Player.current) durations.set(Player.current.fileName, Player.audio.duration);
  Player.emit();
});
Player.audio.addEventListener("timeupdate", () => Player.listeners.forEach((f) => f.tick?.()));
if ("mediaSession" in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler("play", () => Player.toggle());
  ms.setActionHandler("pause", () => Player.toggle());
  ms.setActionHandler("previoustrack", () => Player.previous());
  ms.setActionHandler("nexttrack", () => Player.next());
  try { ms.setActionHandler("stop", () => Player.stop()); } catch { /* not supported */ }
  try { ms.setActionHandler("seekto", (d) => Player.seek(d.seekTime)); } catch { /* not supported */ }
}

const REPEAT_ICON = { OFF: "🔁", ALL: "🔁", ONE: "🔂" };
const REPEAT_LABEL = { OFF: "Repeat off", ALL: "Repeat all", ONE: "Repeat one" };

function audioEditor(box, n, save) {
  let recorder = null, recStart = 0, recTimer = null;
  const top = document.createElement("div"), list = document.createElement("div"), desc = document.createElement("div");
  box.append(top, list, desc);
  descriptionField(desc, n, save);

  const tracks = () => n.attachments.filter((a) => a.mime?.startsWith("audio/"));

  const drawTop = () => {
    top.innerHTML = `
      <div class="row">
        <label class="btn">＋ Add audio<input type="file" multiple accept="audio/*" hidden></label>
        <button data-rec>${recorder ? "⏹ Stop recording" : "🎙 Record"}</button>
        ${recorder ? `<span class="rec">● <span data-rectime>0:00</span></span>` : ""}
      </div>`;
    $("input[type=file]", top).onchange = async (e) => { await addFiles(n, e.target.files); drawTop(); drawList(); };
    $("[data-rec]", top).onclick = () => (recorder ? stopRec() : startRec());
  };

  async function startRec() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast("Microphone not allowed"); }
    const chunks = [];
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const type = (recorder.mimeType || "audio/webm").split(";")[0];
      const blob = new Blob(chunks, { type });
      recorder = null;
      clearInterval(recTimer);
      const d = new Date();
      const name = `Recording ${dayKey(d.getTime())} ${pad2(d.getHours())}-${pad2(d.getMinutes())}.${type.includes("mp4") ? "m4a" : type.split("/")[1]}`;
      await addFiles(n, [new File([blob], name, { type })]);
      drawTop(); drawList();
      toast("Recording saved");
    };
    recorder.start();
    recStart = Date.now();
    drawTop();
    recTimer = setInterval(() => { const el = $("[data-rectime]", top); if (el) el.textContent = fmtMs((Date.now() - recStart) / 1000); }, 500);
  }
  function stopRec() { recorder?.stop(); }

  const drawList = async () => {
    const items = tracks();
    if (!items.length) {
      list.innerHTML = `<p class="muted">No audio yet. Add or record songs, and they become a playlist you can play all, shuffle and reorder.</p>`;
      return;
    }
    const here = Player.noteId === n.id && Player.current;
    const total = items.reduce((s, a) => s + (durations.get(a.fileName) || 0), 0);
    list.innerHTML = `
      <div class="playcard">
        <div class="row">
          <div class="grow"><b>Playlist</b><div class="small">${items.length} ${items.length === 1 ? "track" : "tracks"}${total ? " · " + (total < 3600 ? fmtMs(total) : fmtLong(total)) : ""}</div></div>
          <button class="icon ${Player.shuffle ? "on" : "off"}" data-shuffle title="${Player.shuffle ? "Shuffle on" : "Shuffle off"}">🔀</button>
          <button class="icon ${Player.repeat !== "OFF" ? "on" : "off"}" data-repeat title="${REPEAT_LABEL[Player.repeat]}">${REPEAT_ICON[Player.repeat]}</button>
        </div>
        ${here ? `
          <div class="nowtitle">${esc(Player.current.title)}</div>
          <input type="range" data-seek min="0" max="${Math.max(1, Player.audio.duration || 1)}" step="0.1" value="${Player.audio.currentTime || 0}">
          <div class="row controls">
            <span class="small" data-pos>${fmtMs(Player.audio.currentTime)}</span><span class="grow"></span>
            <button class="icon" data-prev title="Previous">⏮</button>
            <button class="playbtn" data-toggle title="${Player.playing ? "Pause" : "Play"}">${Player.playing ? "⏸" : "▶"}</button>
            <button class="icon" data-next title="Next">⏭</button>
            <span class="grow"></span><span class="small">${fmtMs(Player.audio.duration)}</span>
          </div>` : `<button class="primary wide" data-playall>▶ ${Player.shuffle ? "Shuffle play" : "Play all"}</button>`}
      </div>
      ${items.map((a, i) => {
        const cur = here && Player.current.fileName === a.fileName;
        const d = durations.get(a.fileName);
        return `<div class="track ${cur ? "cur" : ""}" data-i="${i}">
          <span class="tnum">${cur ? (Player.playing ? "🔊" : "⏸") : i + 1}</span>
          <span class="grow"><span class="ttitle">${esc(trackTitle(a))}</span>${d ? `<span class="small muted">${fmtMs(d)}</span>` : ""}</span>
          <button class="icon" data-more title="More">⋮</button></div>`;
      }).join("")}`;

    $("[data-shuffle]", list).onclick = () => Player.toggleShuffle();
    $("[data-repeat]", list).onclick = () => Player.cycleRepeat();
    $("[data-playall]", list)?.addEventListener("click", () => Player.playList(n, Player.shuffle ? Math.floor(Math.random() * items.length) : 0));
    $("[data-toggle]", list)?.addEventListener("click", () => Player.toggle());
    $("[data-prev]", list)?.addEventListener("click", () => Player.previous());
    $("[data-next]", list)?.addEventListener("click", () => Player.next());
    const seek = $("[data-seek]", list);
    if (seek) {
      seek.oninput = () => { seeking = true; $("[data-pos]", list).textContent = fmtMs(+seek.value); };
      seek.onchange = () => { Player.seek(+seek.value); seeking = false; };
    }
    $$(".track", list).forEach((row) => {
      const a = items[+row.dataset.i];
      row.onclick = (e) => {
        if (e.target.closest("[data-more]")) return;
        if (Player.noteId === n.id && Player.current?.fileName === a.fileName) Player.toggle();
        else Player.playList(n, +row.dataset.i);
      };
      $("[data-more]", row).onclick = (e) => attachmentMenu(e.currentTarget, n, a, drawList, [
        { label: "▶ Play", run: () => Player.playList(n, +row.dataset.i) },
      ]);
    });
    // Load track lengths once.
    const missing = items.filter((a) => !durations.has(a.fileName));
    if (missing.length) Promise.all(missing.map((a) => loadDuration(a.fileName))).then(() => { if (box.isConnected) drawList(); });
  };

  let seeking = false;
  const onChange = () => { if (!box.isConnected) { Player.listeners.delete(onChange); return; } drawList(); };
  onChange.tick = () => {
    if (!box.isConnected || seeking || Player.noteId !== n.id) return;
    const s = $("[data-seek]", list), p = $("[data-pos]", list);
    if (s) { s.max = Math.max(1, Player.audio.duration || 1); s.value = Player.audio.currentTime; }
    if (p) p.textContent = fmtMs(Player.audio.currentTime);
  };
  Player.listeners.add(onChange);
  drawTop();
  drawList();
}

/** The bar at the bottom of the page while music plays (open, ⏮ ⏯ ⏭, stop). */
function miniPlayer() {
  const bar = $("#miniPlayer");
  const draw = () => {
    const t = Player.current;
    bar.hidden = !t;
    document.body.classList.toggle("has-mini", !!t);
    if (!t) return;
    bar.innerHTML = `<div class="mp-progress"><span style="width:${Player.audio.duration ? (Player.audio.currentTime / Player.audio.duration) * 100 : 0}%"></span></div>
      <div class="mp-row">
        <button class="mp-info" data-open title="Open the playlist note">🎵 <span><b>${esc(t.title)}</b><small>${esc(Player.noteTitle)} · ${Player.pos + 1} of ${Player.order.length}</small></span></button>
        <button class="icon" data-prev title="Previous">⏮</button>
        <button class="icon" data-toggle title="${Player.playing ? "Pause" : "Play"}">${Player.playing ? "⏸" : "▶"}</button>
        <button class="icon" data-next title="Next">⏭</button>
        <button class="icon" data-stop title="Stop">✕</button>
      </div>`;
    $("[data-open]", bar).onclick = () => openEditor(Player.noteId);
    $("[data-prev]", bar).onclick = () => Player.previous();
    $("[data-toggle]", bar).onclick = () => Player.toggle();
    $("[data-next]", bar).onclick = () => Player.next();
    $("[data-stop]", bar).onclick = () => Player.stop();
  };
  draw.tick = () => {
    const s = $(".mp-progress span", bar);
    if (s && Player.audio.duration) s.style.width = (Player.audio.currentTime / Player.audio.duration) * 100 + "%";
  };
  Player.listeners.add(draw);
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

// ======================= Finance, Expenses, Cooking, Reminder (same data as the app) =======================

const CURRENCIES = ["₱", "$", "€", "£", "¥", "₹", "₩", "฿", "₫", "RM ", "S$", "A$", "C$", "Rp ", "AED ", "SAR "];
const DEBT_KINDS = {
  HOUSE: "🏠 House loan", CAR: "🚗 Car loan", CREDIT_CARD: "💳 Credit card", PERSONAL: "👤 Personal loan",
  STUDENT: "🎓 Student loan", BUSINESS: "🏢 Business loan", OWED_TO_PERSON: "🤝 Owed to someone", OTHER: "💵 Other",
};
const EXPENSE_CATS = {
  FOOD: "🍽️ Food", GROCERIES: "🛒 Groceries", TRANSPORT: "🚌 Transport", BILLS: "🧾 Bills", LOAD: "📱 Load & internet",
  SHOPPING: "🛍️ Shopping", HEALTH: "🏥 Health", HOME: "🏠 Home", FAMILY: "👪 Family", FUN: "🎮 Fun",
  EDUCATION: "🎓 Education", OTHER: "🏷️ Other",
};
const REPEATS = { NONE: "Once", DAILY: "Every day", WEEKLY: "Every week", MONTHLY: "Every month", YEARLY: "Every year" };

function defaultCurrency() {
  const region = (navigator.language || "").split("-")[1] || "";
  return ({ PH: "₱", US: "$", GB: "£", JP: "¥", IN: "₹", KR: "₩", TH: "฿", VN: "₫", MY: "RM ", SG: "S$", AU: "A$", CA: "C$", ID: "Rp " })[region] ||
    (["DE", "FR", "ES", "IT", "NL", "IE", "PT", "AT", "BE", "FI"].includes(region) ? "€" : "₱");
}
const pad2 = (x) => String(x).padStart(2, "0");
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const noonOf = (yyyyMmDd) => { const [y, m, d] = yyyyMmDd.split("-").map(Number); return new Date(y, m - 1, d, 12).getTime(); };
const sameDay = (a, b) => dayKey(a) === dayKey(b);

/** A small form in a dialog. Resolves with the values, "danger" (e.g. Delete), or null (Cancel). */
function formDialog(title, fields, { danger, saveLabel = "Save" } = {}) {
  return new Promise((resolve) => {
    const d = $("#formDialog");
    const input = (f) => {
      const v = f.value ?? "";
      if (f.type === "select") return `<select name="${f.key}">${Object.entries(f.options).map(([k, label]) =>
        `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
      if (f.type === "textarea") return `<textarea name="${f.key}" rows="3" placeholder="${esc(f.placeholder || "")}">${esc(v)}</textarea>`;
      return `<input name="${f.key}" type="${f.type || "text"}" ${f.type === "number" ? 'step="any" inputmode="decimal"' : ""}
        value="${esc(v)}" placeholder="${esc(f.placeholder || "")}" ${f.required ? "required" : ""}>`;
    };
    d.innerHTML = `<form class="dialog-box"><h3>${esc(title)}</h3>
      ${fields.map((f) => `<label class="field">${esc(f.label)}${input(f)}</label>`).join("")}
      <div class="row end">
        ${danger ? `<button type="button" data-danger class="danger-text">${esc(danger)}</button><span class="grow"></span>` : ""}
        <button type="button" data-cancel>Cancel</button><button class="primary" type="submit">${esc(saveLabel)}</button>
      </div></form>`;
    d.classList.add("open");
    const form = $("form", d);
    const done = (v) => { d.classList.remove("open"); d.innerHTML = ""; resolve(v); };
    form.onsubmit = (e) => {
      e.preventDefault();
      const out = {};
      for (const f of fields) {
        const el = form.elements[f.key];
        out[f.key] = f.type === "number" ? (el.value.trim() === "" ? null : Number(el.value.replace(",", ""))) : el.value;
      }
      done(out);
    };
    $("[data-cancel]", d).onclick = () => done(null);
    const dz = $("[data-danger]", d);
    if (dz) dz.onclick = () => done("danger");
    $("input,select,textarea", d)?.focus();
  });
}

// ---------------- Finance ----------------

const isPaidOff = (d) => (d.balance || 0) <= 0.005;
function nextDueDate(d, today = new Date()) {
  if (!(d.dueDay >= 1 && d.dueDay <= 31) || isPaidOff(d)) return null;
  const y = today.getFullYear(), m = today.getMonth();
  const clamp = (yy, mm) => new Date(yy, mm, Math.min(d.dueDay, new Date(yy, mm + 1, 0).getDate()));
  const paidThisMonth = (d.payments || []).some((p) => { const x = new Date(p.date); return x.getFullYear() === y && x.getMonth() === m; });
  return paidThisMonth ? clamp(y, m + 1) : clamp(y, m);
}
function dueLabel(date) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - t) / 86400000);
  return days < 0 ? "overdue" : days === 0 ? "due today" : days === 1 ? "due tomorrow" : `due in ${days} days`;
}
function monthsLeft(d) {
  if (isPaidOff(d)) return 0;
  const P = d.monthly || 0, B = d.balance || 0, r = (d.rate || 0) / 100 / 12;
  if (P <= 0) return null;
  if (r === 0) return Math.ceil(B / P);
  if (P <= B * r) return null;
  return Math.ceil(-Math.log(1 - (r * B) / P) / Math.log(1 + r));
}

function financeEditor(box, n) {
  n.debts = n.debts || [];
  if (!n.currency) n.currency = defaultCurrency();
  const open = new Set();
  const draw = () => {
    const cur = n.currency;
    const owed = n.debts.reduce((s, d) => s + Math.max(0, d.balance || 0), 0);
    const orig = n.debts.reduce((s, d) => s + (d.original || 0), 0);
    const paid = n.debts.reduce((s, d) => s + Math.max(0, (d.original || 0) - (d.balance || 0)), 0);
    const monthly = n.debts.filter((d) => !isPaidOff(d)).reduce((s, d) => s + (d.monthly || 0), 0);
    const pct = orig > 0 ? Math.min(100, Math.round((paid / orig) * 100)) : 0;
    const upcoming = n.debts.map((d) => [d, nextDueDate(d)]).filter(([, x]) => x).sort((a, b) => a[1] - b[1]).slice(0, 3);
    box.innerHTML = `
      <div class="sumcard">
        <div class="row"><span class="grow">Total owed</span>
          <select data-cur>${CURRENCIES.map((c) => `<option ${c === cur ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
        <div class="big">${money(owed, cur)}</div>
        ${orig > 0 ? `<div class="bar"><span style="width:${pct}%"></span></div>
          <div class="small">${pct}% paid · ${money(paid, cur)} of ${money(orig, cur)}</div>` : ""}
        <div class="row small"><span class="grow">Monthly payments <b>${money(monthly, cur)}</b></span>
          <span>Active <b>${n.debts.filter((d) => !isPaidOff(d)).length}</b></span></div>
        ${upcoming.length ? `<div class="small"><b>Coming up</b>${upcoming.map(([d, x]) =>
          `<div class="row"><span class="grow ${dueLabel(x) === "overdue" ? "danger-text" : ""}">${esc(d.name || DEBT_KINDS[d.kind] || "Debt")} · ${dueLabel(x)}</span>
           <span>${money(d.monthly, cur)}</span></div>`).join("")}</div>` : ""}
      </div>
      ${n.debts.map((d) => {
        const dpct = d.original > 0 ? Math.min(100, Math.round((Math.max(0, d.original - d.balance) / d.original) * 100)) : 0;
        const due = nextDueDate(d), months = monthsLeft(d);
        const payoff = months == null ? (d.monthly > 0 ? "Payment too low to cover interest" : "Add a monthly payment")
          : months === 0 ? "Paid off" : `${new Date(new Date().getFullYear(), new Date().getMonth() + months, 1).toLocaleDateString([], { month: "short", year: "numeric" })} · ${months} months`;
        return `<div class="debt box" data-id="${esc(d.id)}">
          <div class="row"><b class="grow">${esc((DEBT_KINDS[d.kind] || "💵").split(" ")[0])} ${esc(d.name || DEBT_KINDS[d.kind] || "Debt")}</b>
            <span class="muted small">${esc([DEBT_KINDS[d.kind]?.slice(3), d.lender].filter(Boolean).join(" · "))}</span></div>
          <div class="big2">${isPaidOff(d) ? "✅ Paid off!" : money(d.balance, cur)}
            ${!isPaidOff(d) && d.original ? `<span class="muted small"> left of ${money(d.original, cur)}</span>` : ""}</div>
          ${d.original ? `<div class="bar thin"><span style="width:${dpct}%"></span></div><div class="muted small">${dpct}% paid</div>` : ""}
          <div class="facts">
            <div>Monthly<b>${d.monthly ? money(d.monthly, cur) : "—"}</b></div>
            <div>Interest<b>${d.rate || 0}% / yr</b></div>
            <div>Next due<b>${due ? `${due.toLocaleDateString([], { month: "short", day: "numeric" })} · ${dueLabel(due)}` : "Not set"}</b></div>
            <div>Paid off by<b>${esc(payoff)}</b></div>
          </div>
          <div class="row">
            ${!isPaidOff(d) ? `<button class="primary" data-pay>Record payment</button>` : ""}
            ${(d.payments || []).length ? `<button data-hist>History (${d.payments.length})</button>` : ""}
            <span class="grow"></span><button data-edit>Edit</button>
          </div>
          ${open.has(d.id) ? `<div class="hist">${(d.payments || []).map((p) => `<div class="row small" data-pid="${esc(p.id)}">
            <span class="grow">${new Date(p.date).toLocaleDateString()}</span><span>${money(p.amount, cur)}</span>
            <button class="icon" data-undo title="Undo payment">✕</button></div>`).join("")}</div>` : ""}
        </div>`;
      }).join("")}
      <button class="primary wide" data-add>＋ Add loan or debt</button>`;

    $("[data-cur]", box).onchange = (e) => { n.currency = e.target.value; saveNote(n); draw(); };
    $("[data-add]", box).onclick = () => editDebt(null);
    $$(".debt", box).forEach((el) => {
      const d = n.debts.find((x) => x.id === el.dataset.id);
      $("[data-edit]", el).onclick = () => editDebt(d);
      const pay = $("[data-pay]", el);
      if (pay) pay.onclick = async () => {
        const v = await formDialog(`Record payment · ${d.name || "Debt"}`, [
          { key: "amount", label: `Amount paid (${cur.trim()}) · balance ${money(d.balance, cur)}`, type: "number", required: true,
            value: String(d.monthly > 0 ? Math.min(d.monthly, d.balance) : d.balance) },
        ]);
        if (!v || !(v.amount > 0)) return;
        d.balance = Math.max(0, (d.balance || 0) - v.amount);
        d.payments = [{ id: uuid(), amount: v.amount, date: now() }, ...(d.payments || [])];
        await saveNote(n); draw();
      };
      const hist = $("[data-hist]", el);
      if (hist) hist.onclick = () => { open.has(d.id) ? open.delete(d.id) : open.add(d.id); draw(); };
      $$("[data-undo]", el).forEach((b) => (b.onclick = async () => {
        const p = d.payments.find((x) => x.id === b.closest("[data-pid]").dataset.pid);
        if (!p || !confirm(`Undo the payment of ${money(p.amount, cur)}?`)) return;
        d.balance = (d.balance || 0) + p.amount;
        d.payments = d.payments.filter((x) => x !== p);
        await saveNote(n); draw();
      }));
    });
  };

  async function editDebt(d) {
    const v = await formDialog(d ? "Edit debt" : "Add loan or debt", [
      { key: "kind", label: "Type", type: "select", options: DEBT_KINDS, value: d?.kind || "HOUSE" },
      { key: "name", label: "Name (e.g. Condo, Vios, BDO card)", value: d?.name || "" },
      { key: "lender", label: "Lender / who you owe (optional)", value: d?.lender || "" },
      { key: "original", label: `Original amount (${n.currency.trim()})`, type: "number", value: d ? String(d.original ?? "") : "" },
      { key: "balance", label: "Remaining balance (blank = same as original)", type: "number", value: d ? String(d.balance ?? "") : "" },
      { key: "monthly", label: "Monthly payment", type: "number", value: d?.monthly ? String(d.monthly) : "" },
      { key: "rate", label: "Interest rate % per year", type: "number", value: d?.rate ? String(d.rate) : "" },
      { key: "dueDay", label: "Due day of the month (1–31)", type: "number", value: d?.dueDay ? String(d.dueDay) : "" },
    ], { danger: d ? "Delete" : null });
    if (!v) return;
    if (v === "danger") {
      if (!confirm(`Delete ${d.name || "this debt"} and its payment history?`)) return;
      n.debts = n.debts.filter((x) => x !== d);
    } else {
      if (v.original == null && v.balance == null) { toast("Enter the amount"); return; }
      const original = v.original ?? v.balance;
      const values = {
        kind: v.kind, name: v.name.trim(), lender: v.lender.trim(), original, balance: v.balance ?? original,
        monthly: v.monthly || 0, rate: v.rate || 0,
        dueDay: v.dueDay >= 1 && v.dueDay <= 31 ? Math.round(v.dueDay) : 0,
      };
      if (d) Object.assign(d, values);
      else n.debts.push({ id: uuid(), payments: [], ...values });
    }
    await saveNote(n);
    draw();
  }
  draw();
}

// ---------------- Expenses ----------------

const expenseMonth = new Map(); // which month each Expenses note is showing

function expensesCsv(n) {
  return "Date,Category,Description,Amount\n" + [...(n.expenses || [])].sort((a, b) => a.date - b.date).map((e) =>
    `${dayKey(e.date)},${(EXPENSE_CATS[e.category] || e.category).slice(3).trim()},"${(e.description || "").replace(/"/g, '""')}",${Number(e.amount).toFixed(2)}`).join("\n") + "\n";
}

function expensesEditor(box, n) {
  n.expenses = n.expenses || [];
  if (!n.currency) n.currency = defaultCurrency();
  let cat = "FOOD";
  const draw = () => {
    const cur = n.currency;
    const now0 = new Date();
    const ym = expenseMonth.get(n.id) || `${now0.getFullYear()}-${pad2(now0.getMonth() + 1)}`;
    const [Y, M] = ym.split("-").map(Number);
    const inMonth = n.expenses.filter((e) => { const d = new Date(e.date); return d.getFullYear() === Y && d.getMonth() + 1 === M; })
      .sort((a, b) => b.date - a.date);
    const total = inMonth.reduce((s, e) => s + e.amount, 0);
    const isNow = Y === now0.getFullYear() && M === now0.getMonth() + 1;
    const days = isNow ? now0.getDate() : new Date(Y, M, 0).getDate();
    const byCat = Object.entries(inMonth.reduce((o, e) => ((o[e.category] = (o[e.category] || 0) + e.amount), o), {})).sort((a, b) => b[1] - a[1]);
    const used = n.budget > 0 ? total / n.budget : 0;
    const groups = [];
    inMonth.forEach((e) => { const k = dayKey(e.date); const g = groups.at(-1); g && g.k === k ? g.list.push(e) : groups.push({ k, list: [e] }); });
    const dayName = (k) => k === dayKey(now()) ? "Today" : k === dayKey(now() - 86400000) ? "Yesterday"
      : new Date(noonOf(k)).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });

    box.innerHTML = `
      <div class="box">
        <b>Add expense</b>
        <div class="catchips">${Object.entries(EXPENSE_CATS).map(([k, l]) => `<button class="chip ${k === cat ? "on" : ""}" data-cat="${k}">${l}</button>`).join("")}</div>
        <div class="row">
          <input data-amt class="grow" type="number" step="any" inputmode="decimal" placeholder="Amount (${esc(cur.trim())})">
          <input data-date type="date" value="${dayKey(now())}">
        </div>
        <div class="row"><input data-desc class="grow" placeholder="What for? (optional)"><button class="primary" data-addexp>＋ Add</button></div>
      </div>
      <div class="sumcard">
        <div class="row"><button class="icon" data-prev>‹</button>
          <b class="grow center">${new Date(Y, M - 1, 1).toLocaleDateString([], { month: "long", year: "numeric" })}</b>
          <button class="icon" data-next>›</button></div>
        <div class="small">Spent</div>
        <div class="big">${money(total, cur)}</div>
        <div class="small">${inMonth.length} ${inMonth.length === 1 ? "expense" : "expenses"}${total > 0 ? ` · about ${money(total / days, cur)} a day` : ""}</div>
        ${n.budget > 0 ? `<div class="bar ${used > 1 ? "over" : ""}"><span style="width:${Math.min(100, used * 100)}%"></span></div>
          <div class="small ${used > 1 ? "danger-text" : ""}">${used <= 1 ? `${money(n.budget - total, cur)} left of ${money(n.budget, cur)} budget`
            : `${money(total - n.budget, cur)} over the ${money(n.budget, cur)} budget`}</div>` : ""}
        ${byCat.map(([c, a]) => `<div class="catrow"><span class="grow">${esc(EXPENSE_CATS[c] || c)}</span>
          <span>${money(a, cur)} <span class="muted">${Math.round((a / total) * 100)}%</span></span>
          <div class="bar thin"><span style="width:${(a / total) * 100}%"></span></div></div>`).join("")}
      </div>
      <div class="row">
        <button data-budget>${n.budget > 0 ? `Budget ${money(n.budget, cur)}` : "Set monthly budget"}</button>
        <select data-cur>${CURRENCIES.map((c) => `<option ${c === cur ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <button data-csv ${n.expenses.length ? "" : "disabled"}>Export CSV</button>
      </div>
      ${inMonth.length ? "" : `<p class="muted">Nothing spent in this month yet.</p>`}
      ${groups.map((g) => `<div class="row dayhead"><b class="grow">${dayName(g.k)}</b><b>${money(g.list.reduce((s, e) => s + e.amount, 0), cur)}</b></div>
        ${g.list.map((e) => `<div class="exp" data-id="${esc(e.id)}"><span class="ico">${(EXPENSE_CATS[e.category] || "🏷️").split(" ")[0]}</span>
          <span class="grow">${esc(e.description || (EXPENSE_CATS[e.category] || e.category).slice(3))}
            ${e.description ? `<span class="muted small"> · ${esc((EXPENSE_CATS[e.category] || e.category).slice(3))}</span>` : ""}</span>
          <b>${money(e.amount, cur)}</b></div>`).join("")}`).join("")}`;

    $$("[data-cat]", box).forEach((b) => (b.onclick = () => { cat = b.dataset.cat; $$("[data-cat]", box).forEach((x) => x.classList.toggle("on", x === b)); }));
    const add = async () => {
      const amt = Number($("[data-amt]", box).value.replace(",", ""));
      if (!(amt > 0)) { toast("Enter an amount"); return; }
      const date = noonOf($("[data-date]", box).value || dayKey(now()));
      const e = { id: uuid(), amount: amt, category: cat, description: $("[data-desc]", box).value.trim(), date };
      n.expenses.push(e);
      expenseMonth.set(n.id, dayKey(date).slice(0, 7));
      await saveNote(n);
      toast(`Added ${money(amt, cur)} · ${EXPENSE_CATS[cat].slice(3)}`);
      draw();
      $("[data-amt]", box).focus();
    };
    $("[data-addexp]", box).onclick = add;
    $("[data-amt]", box).onkeydown = (e) => { if (e.key === "Enter") add(); };
    $("[data-desc]", box).onkeydown = (e) => { if (e.key === "Enter") add(); };
    const shift = (k) => { const d = new Date(Y, M - 1 + k, 1); expenseMonth.set(n.id, `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`); draw(); };
    $("[data-prev]", box).onclick = () => shift(-1);
    $("[data-next]", box).onclick = () => shift(1);
    $("[data-cur]", box).onchange = (e) => { n.currency = e.target.value; saveNote(n); draw(); };
    $("[data-budget]", box).onclick = async () => {
      const v = await formDialog("Monthly budget", [{ key: "budget", label: `Amount (${cur.trim()}), blank for none`, type: "number", value: n.budget > 0 ? String(n.budget) : "" }]);
      if (!v) return;
      n.budget = v.budget > 0 ? v.budget : 0;
      await saveNote(n); draw();
    };
    $("[data-csv]", box).onclick = () => {
      const url = URL.createObjectURL(new Blob([expensesCsv(n)], { type: "text/csv" }));
      Object.assign(document.createElement("a"), { href: url, download: `${(n.title || "expenses").replace(/[^\w.-]+/g, "_")}.csv` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    };
    $$(".exp", box).forEach((row) => (row.onclick = async () => {
      const e = n.expenses.find((x) => x.id === row.dataset.id);
      const v = await formDialog("Edit expense", [
        { key: "category", label: "Category", type: "select", options: EXPENSE_CATS, value: e.category },
        { key: "amount", label: `Amount (${cur.trim()})`, type: "number", value: String(e.amount), required: true },
        { key: "description", label: "What for?", value: e.description || "" },
        { key: "date", label: "Date", type: "date", value: dayKey(e.date) },
      ], { danger: "Delete" });
      if (!v) return;
      if (v === "danger") { if (!confirm("Delete this expense?")) return; n.expenses = n.expenses.filter((x) => x !== e); }
      else if (v.amount > 0) Object.assign(e, { category: v.category, amount: v.amount, description: v.description.trim(), date: v.date ? noonOf(v.date) : e.date });
      await saveNote(n); draw();
    }));
  };
  draw();
}

// ---------------- Reminder ----------------

function addMonthsClamped(date, k) {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + k);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d;
}
/** Next time a reminder rings after `after` (same rules as the app). */
function nextFire(r, after = now()) {
  if (!r || !(r.at > 0)) return null;
  if (!r.repeat || r.repeat === "NONE") return r.done || r.at <= after ? null : r.at;
  if (r.at > after) return r.at;
  const start = new Date(r.at);
  if (r.repeat === "DAILY" || r.repeat === "WEEKLY") {
    const step = r.repeat === "DAILY" ? 1 : 7;
    let k = Math.max(0, Math.floor((after - r.at) / (86400000 * step)) - 1);
    let t;
    do { t = new Date(start); t.setDate(start.getDate() + k * step); k++; } while (t.getTime() <= after);
    return t.getTime();
  }
  const months = r.repeat === "MONTHLY" ? 1 : 12;
  const a = new Date(after);
  let k = Math.max(0, ((a.getFullYear() - start.getFullYear()) * 12 + a.getMonth() - start.getMonth()) / months - 1 | 0);
  let t;
  do { t = addMonthsClamped(start, k * months); k++; } while (t.getTime() <= after);
  return t.getTime();
}
function relTime(target, base = now()) {
  const diff = target - base, mins = Math.floor(Math.abs(diff) / 60000);
  const txt = mins < 1 ? (diff >= 0 ? "now" : "just now") : mins < 60 ? `${mins} min` : mins < 1440 ? `${Math.floor(mins / 60)} hr${mins >= 120 ? "s" : ""}` : `${Math.floor(mins / 1440)} day${mins >= 2880 ? "s" : ""}`;
  if (mins < 1) return txt;
  return diff >= 0 ? `in ${txt}` : `${txt} ago`;
}
const toLocalInput = (ms) => { const d = new Date(ms); return `${dayKey(ms)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

function defaultReminderTime() {
  const d = new Date(now() + 90 * 60000);
  d.setMinutes(0, 0, 0);
  return d.getTime();
}

function reminderEditor(box, n) {
  if (!n.reminder) n.reminder = { at: defaultReminderTime(), repeat: "NONE", done: false };
  const r = n.reminder;
  const draw = () => {
    const next = nextFire(r);
    const doneOnce = r.done && r.repeat === "NONE";
    const status = doneOnce ? "Done" : next == null ? `Rang ${relTime(r.at)}` : relTime(next) + (r.repeat !== "NONE" ? ` · ${REPEATS[r.repeat].toLowerCase()}` : "");
    const shown = new Date(r.at);
    box.innerHTML = `
      <div class="sumcard ${doneOnce ? "dim" : ""}">
        <div class="small">⏰ ${esc(status.charAt(0).toUpperCase() + status.slice(1))}</div>
        <div class="huge ${doneOnce ? "done" : ""}">${shown.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>
        <div>${shown.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</div>
        ${r.repeat !== "NONE" && next && next !== r.at ? `<div class="small">Next: ${new Date(next).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>` : ""}
      </div>
      <label class="field">Date and time<input data-at type="datetime-local" value="${toLocalInput(r.at)}"></label>
      <div class="small muted">Quick pick</div>
      <div class="catchips">
        <button class="chip" data-q="10m">In 10 min</button><button class="chip" data-q="1h">In 1 hour</button>
        <button class="chip" data-q="tonight">Tonight 8 PM</button><button class="chip" data-q="tom">Tomorrow 9 AM</button>
        <button class="chip" data-q="week">Next week</button>
      </div>
      <div class="small muted">Repeat</div>
      <div class="catchips">${Object.entries(REPEATS).map(([k, l]) => `<button class="chip ${r.repeat === k ? "on" : ""}" data-rep="${k}">${l}</button>`).join("")}</div>
      ${r.repeat === "NONE" ? `<label class="row"><input type="checkbox" data-done ${r.done ? "checked" : ""}> Done</label>` : ""}
      <div class="notice small">📱 Rings on your phone once you import this into the app.
        This browser can also notify you while All Notes is open.
        ${"Notification" in window && Notification.permission !== "granted" ? `<button data-notify>Allow browser notifications</button>` : "Notification" in window ? "✅ Browser notifications on." : ""}</div>`;
    const set = async (ms) => { r.at = ms; r.done = false; await saveNote(n); draw(); };
    $("[data-at]", box).onchange = (e) => { if (e.target.value) set(new Date(e.target.value).getTime()); };
    $$("[data-q]", box).forEach((b) => (b.onclick = () => {
      const d = new Date();
      const at = new Date(r.at);
      if (b.dataset.q === "10m") return set(now() + 10 * 60000);
      if (b.dataset.q === "1h") return set(now() + 60 * 60000);
      if (b.dataset.q === "tonight") { d.setHours(20, 0, 0, 0); if (d.getTime() < now()) d.setDate(d.getDate() + 1); return set(d.getTime()); }
      if (b.dataset.q === "tom") { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return set(d.getTime()); }
      d.setDate(d.getDate() + 7); d.setHours(at.getHours(), at.getMinutes(), 0, 0); return set(d.getTime());
    }));
    $$("[data-rep]", box).forEach((b) => (b.onclick = async () => { r.repeat = b.dataset.rep; await saveNote(n); draw(); }));
    const dn = $("[data-done]", box);
    if (dn) dn.onchange = async () => { r.done = dn.checked; await saveNote(n); draw(); };
    const nb = $("[data-notify]", box);
    if (nb) nb.onclick = async () => { await Notification.requestPermission(); draw(); };
  };
  draw();
}

/** While the page is open, show a browser notification when a Reminder note's time comes. */
let reminderLastCheck = now();
function checkReminders() {
  const t = now();
  for (const n of notes) {
    if (n.type !== "REMINDER" || !n.reminder) continue;
    const f = nextFire(n.reminder, reminderLastCheck);
    if (f && f <= t) {
      const title = n.locked ? "Reminder" : (n.title || "Reminder");
      const body = n.locked ? "Open All Notes to see it" : (n.content || "").split("\n")[0];
      if ("Notification" in window && Notification.permission === "granted") {
        try { new Notification("⏰ " + title, { body, icon: "icon.svg", tag: n.id }); } catch { /* some browsers need a service worker */ }
      }
      toast("⏰ " + title);
      beep(3);
    }
  }
  reminderLastCheck = t;
}

/** A short alarm sound (used by reminders and cooking timers). */
function beep(times = 3) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < times; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880;
      o.connect(g); g.connect(ctx.destination);
      const s = ctx.currentTime + i * 0.5;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.4, s + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.35);
      o.start(s); o.stop(s + 0.4);
    }
    navigator.vibrate?.([300, 150, 300, 150, 300]);
  } catch { /* no sound available */ }
}

// ---------------- Cooking ----------------

const QUANTITY_AT_START = /^\s*([\d½¼¾⅓⅔][\d\s/.,½¼¾⅓⅔-]*\s*(?:cups?|c\.|tbsp|tablespoons?|tsp|teaspoons?|kg|g|grams?|ml|l|liters?|lbs?|pounds?|oz|ounces?|pcs?|pieces?|cloves?|slices?|cans?|packs?|bunch(?:es)?|pinch(?:es)?|dash(?:es)?|thumbs?)?\.?)\s+(.+)$/i;
function parseIngredientLine(raw) {
  const line = raw.trim().replace(/^[-•*·–]+/, "").trim();
  if (!line) return null;
  const m = QUANTITY_AT_START.exec(line);
  return m ? { id: uuid(), amount: m[1].trim(), name: m[2].trim(), media: [] } : { id: uuid(), amount: "", name: line, media: [] };
}
function parseStepLine(raw) {
  const t = raw.trim().replace(/^\s*(?:step\s*)?\d+\s*[.):-]\s*/i, "").replace(/^[-•*·–]+/, "").trim();
  return t || null;
}
function detectTimerSeconds(text) {
  const m = /(\d+(?:[.,]\d+)?)\s*(?:-\s*\d+\s*)?(seconds?|secs?|minutes?|mins?|minuto|minutos|hours?|hrs?|oras)\b/i.exec(text || "");
  if (!m) return null;
  const v = parseFloat(m[1].replace(",", "."));
  const u = m[2].toLowerCase();
  const s = Math.round(u.startsWith("sec") ? v : u.startsWith("h") || u === "oras" ? v * 3600 : v * 60);
  return s >= 1 && s <= 86400 ? s : null;
}
function ingredientsInStep(text, ingredients) {
  const t = (text || "").toLowerCase();
  return ingredients.filter((ing) => {
    const name = (ing.name || "").toLowerCase().trim();
    if (name.length < 3) return false;
    if (t.includes(name)) return true;
    return name.split(/\s+/).filter((w) => w.length >= 4).some((w) =>
      new RegExp("\\b" + w.replace(/s$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "s?\\b").test(t));
  });
}
const fmtTimer = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${pad2(m)}:${pad2(x)}` : `${m}:${pad2(x)}`; };

async function storeUpload(file) {
  const fileName = `${uuid()}.${extOf(file.name, file.type)}`;
  await dbPut("media", { blob: file, mime: file.type }, fileName);
  return { fileName, name: file.name, mime: file.type || "application/octet-stream" };
}
const mediaTag = (m, cls = "") => m.mime?.startsWith("video/")
  ? `<video class="${cls}" data-media="${esc(m.fileName)}" controls preload="metadata"></video>`
  : `<img class="${cls}" data-media="${esc(m.fileName)}" alt="">`;

function cookingEditor(box, n, save) {
  if (!n.recipe) n.recipe = { servings: 0, prepMinutes: 0, cookMinutes: 0, ingredients: [], steps: [] };
  const r = n.recipe;
  r.ingredients = r.ingredients || [];
  r.steps = r.steps || [];
  if (!r.ingredients.length) r.ingredients.push({ id: uuid(), amount: "", name: "", media: [] });
  if (!r.steps.length) r.steps.push({ id: uuid(), text: "", media: [] });

  const draw = () => {
    const session = cookSessions.get(n.id);
    box.innerHTML = `
      <button class="primary wide big-btn" data-cook>🍳 ${session?.started && !session.finished ? `Continue cooking (step ${session.page})` : "Start cooking"}</button>
      <div class="row"><h4 class="grow">Ingredients (${r.ingredients.filter((i) => i.name).length})</h4><button data-pasteing>📋 Paste list</button></div>
      ${r.ingredients.map((i) => `<div class="ing" data-id="${esc(i.id)}">
        <label class="ingphoto" title="Add a photo">${(i.media || [])[0] ? mediaTag(i.media[0]) : "📷"}<input type="file" accept="image/*" hidden></label>
        ${(i.media || [])[0] ? `<button class="icon small" data-rmphoto title="Remove photo">✕</button>` : ""}
        <input data-amt placeholder="2 cups" value="${esc(i.amount)}">
        <input data-name class="grow" placeholder="Ingredient" value="${esc(i.name)}">
        <button class="icon" data-rm title="Remove ingredient">✕</button></div>`).join("")}
      <button data-adding>＋ Add ingredient</button>
      <div class="row"><h4 class="grow">Steps</h4><button data-pastesteps>📋 Paste steps</button></div>
      <p class="muted small">Keep each step short, like “Heat the oil” then “Add the garlic”. In cooking mode you tick each one to go to the next.</p>
      ${r.steps.map((s, k) => `<div class="step" data-id="${esc(s.id)}">
        <span class="num">${k + 1}</span>
        <div class="grow">
          <textarea data-text rows="2" placeholder="e.g. Simmer for 15 minutes">${esc(s.text)}</textarea>
          ${detectTimerSeconds(s.text) ? `<div class="small accent">⏱ Timer ${fmtTimer(detectTimerSeconds(s.text))} in cooking mode</div>` : ""}
          ${(s.media || []).length ? `<div class="stepmedia">${s.media.map((m, j) => `<div class="sm">${mediaTag(m)}<button class="icon" data-rmm="${j}" title="Remove">✕</button></div>`).join("")}</div>` : ""}
        </div>
        <div class="col">
          <label class="icon" title="Add photo or video">🖼️<input type="file" accept="image/*,video/*" multiple hidden></label>
          <button class="icon" data-rm title="Remove step">✕</button>
        </div></div>`).join("")}
      <button data-addstep>＋ Add step</button>`;
    hydrateMedia(box);

    $("[data-cook]", box).onclick = () => {
      const ok = r.ingredients.some((i) => i.name) || r.steps.some((s) => s.text);
      if (!ok) return toast("Add ingredients or steps first");
      openCookingMode(n, draw);
    };
    $$(".ing", box).forEach((row) => {
      const ing = r.ingredients.find((x) => x.id === row.dataset.id);
      $("[data-amt]", row).oninput = (e) => { ing.amount = e.target.value; save(); };
      $("[data-name]", row).oninput = (e) => { ing.name = e.target.value; save(); };
      $("[data-rm]", row).onclick = () => { r.ingredients = r.ingredients.filter((x) => x !== ing); saveNote(n); draw(); };
      $("input[type=file]", row).onchange = async (e) => {
        if (!e.target.files[0]) return;
        ing.media = [await storeUpload(e.target.files[0])];
        await saveNote(n); cleanupMedia(); draw();
      };
      const rp = $("[data-rmphoto]", row);
      if (rp) rp.onclick = async () => { if (!confirm("Remove this photo?")) return; ing.media = []; await saveNote(n); cleanupMedia(); draw(); };
    });
    $$(".step", box).forEach((row) => {
      const st = r.steps.find((x) => x.id === row.dataset.id);
      $("[data-text]", row).oninput = (e) => { st.text = e.target.value; save(); };
      $("[data-text]", row).onblur = () => draw();
      $("[data-rm]", row).onclick = () => { if (st.text && !confirm("Remove this step?")) return; r.steps = r.steps.filter((x) => x !== st); saveNote(n); draw(); };
      $("input[type=file]", row).onchange = async (e) => {
        for (const f of e.target.files) (st.media = st.media || []).push(await storeUpload(f));
        await saveNote(n); draw();
      };
      $$("[data-rmm]", row).forEach((b) => (b.onclick = async () => {
        if (!confirm("Remove this photo/video?")) return;
        st.media.splice(+b.dataset.rmm, 1);
        await saveNote(n); cleanupMedia(); draw();
      }));
    });
    $("[data-adding]", box).onclick = () => { r.ingredients.push({ id: uuid(), amount: "", name: "", media: [] }); saveNote(n); draw(); $$(".ing [data-amt]", box).at(-1)?.focus(); };
    $("[data-addstep]", box).onclick = () => { r.steps.push({ id: uuid(), text: "", media: [] }); saveNote(n); draw(); $$(".step textarea", box).at(-1)?.focus(); };
    const readClip = async () => { try { return await navigator.clipboard.readText(); } catch { toast("Allow clipboard access, or paste with Ctrl+V into a box"); return ""; } };
    $("[data-pasteing]", box).onclick = async () => {
      const list = (await readClip()).split("\n").map(parseIngredientLine).filter(Boolean);
      if (!list.length) return toast("Copy a list of ingredients first (one per line)");
      r.ingredients = [...r.ingredients.filter((i) => i.name || i.amount || (i.media || []).length), ...list];
      await saveNote(n); draw(); toast(`Added ${list.length} ingredients`);
    };
    $("[data-pastesteps]", box).onclick = async () => {
      const list = (await readClip()).split("\n").map(parseStepLine).filter(Boolean);
      if (!list.length) return toast("Copy the steps first (one per line)");
      r.steps = [...r.steps.filter((s) => s.text || (s.media || []).length), ...list.map((text) => ({ id: uuid(), text, media: [] }))];
      await saveNote(n); draw(); toast(`Added ${list.length} steps`);
    };
  };
  draw();
}

// Cooking mode: tick each step to go to the next, until "Done cooking!".
const cookSessions = new Map();

async function openCookingMode(n, onClose) {
  const r = n.recipe;
  const ingredients = r.ingredients.filter((i) => i.name || i.amount);
  const steps = r.steps.filter((s) => s.text || (s.media || []).length);
  const last = steps.length + 1;
  const S = cookSessions.get(n.id) || { page: 0, done: new Set(), checked: new Set(), startedAt: 0, finishedAt: 0, started: false, finished: false };
  cookSessions.set(n.id, S);
  let speak = false, timerLeft = null, timerId = null, ringing = false, overview = false, wake = null;
  try { wake = await navigator.wakeLock?.request("screen"); } catch { /* not supported */ }

  const el = $("#cook");
  el.classList.add("open");
  const say = (t) => { if (speak && "speechSynthesis" in window) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t)); } };
  const goTo = (p) => {
    S.page = Math.max(0, Math.min(last, p));
    if (S.page >= 1 && !S.started) { S.started = true; S.startedAt = now(); }
    if (S.page === last && !S.finished) { S.finished = true; S.finishedAt = now(); }
    overview = false;
    draw();
    if (S.page >= 1 && S.page <= steps.length) say(`Step ${S.page}. ${steps[S.page - 1].text}`);
    if (S.page === last) say("Done cooking. Enjoy your meal!");
  };
  const complete = (st) => {
    S.done.add(st.id);
    let q = S.page + 1;
    while (q <= steps.length && S.done.has(steps[q - 1].id)) q++;
    if (q <= steps.length) return goTo(q);
    const skipped = steps.findIndex((s) => !S.done.has(s.id));
    goTo(skipped === -1 ? last : skipped + 1);
  };
  const close = () => {
    el.classList.remove("open");
    el.innerHTML = "";
    clearInterval(timerId);
    speechSynthesis?.cancel?.();
    wake?.release?.().catch(() => {});
    document.removeEventListener("keydown", onKey, true);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);
  const startTimer = (secs) => {
    clearInterval(timerId); ringing = false; timerLeft = secs;
    timerId = setInterval(() => {
      timerLeft--;
      if (timerLeft <= 0) { clearInterval(timerId); timerLeft = 0; ringing = true; beep(6); say("Time's up!"); }
      drawTimer();
    }, 1000);
    drawTimer();
  };
  const drawTimer = () => {
    const t = $(".cook-timer", el);
    if (!t) return;
    if (timerLeft == null) { t.innerHTML = ""; t.hidden = true; return; }
    t.hidden = false;
    t.className = "cook-timer" + (ringing ? " ring" : "");
    t.innerHTML = `⏱ <b class="grow">${ringing ? "Time's up!" : fmtTimer(timerLeft)}</b>
      ${ringing ? `<button data-tstop class="primary">Stop</button>` : `<button data-tcancel>Cancel</button>`}`;
    const s = $("[data-tstop]", t), c = $("[data-tcancel]", t);
    if (s) s.onclick = () => { ringing = false; timerLeft = null; drawTimer(); };
    if (c) c.onclick = () => { clearInterval(timerId); timerLeft = null; drawTimer(); };
  };

  function draw() {
    const page = S.page;
    const doneCount = steps.filter((s) => S.done.has(s.id)).length;
    let body = "";
    if (overview) {
      body = `<h2>All steps</h2><button data-jump="0">Ingredients / get ready</button>` + steps.map((s, i) => `
        <div class="ovstep ${page === i + 1 ? "cur" : ""}" data-jump="${i + 1}">
          <input type="checkbox" data-tick="${esc(s.id)}" ${S.done.has(s.id) ? "checked" : ""}>
          <span class="${S.done.has(s.id) ? "done" : ""}">${i + 1}. ${esc(s.text)}</span></div>`).join("");
    } else if (page === 0) {
      body = `<h2>Get ready</h2>
        <p class="muted">${ingredients.length ? `Tick each ingredient as you set it out (${ingredients.filter((i) => S.checked.has(i.id)).length}/${ingredients.length})` : "No ingredients listed."}</p>
        ${ingredients.map((i) => `<label class="cookling ${S.checked.has(i.id) ? "done" : ""}">
          <input type="checkbox" data-ing="${esc(i.id)}" ${S.checked.has(i.id) ? "checked" : ""}>
          <span class="grow">${i.amount ? `<b>${esc(i.amount)}</b> ` : ""}${esc(i.name)}</span>
          ${(i.media || [])[0] ? mediaTag(i.media[0], "ingthumb") : ""}</label>`).join("")}`;
    } else if (page === last) {
      const mins = S.finishedAt > S.startedAt ? Math.round((S.finishedAt - S.startedAt) / 60000) : 0;
      body = `<div class="center finish"><div class="emoji">🎉</div><h2>Done cooking!</h2>
        <p>${esc(n.title || "Your dish")} is ready. Enjoy your meal!</p>
        <p class="muted">${doneCount} of ${steps.length} steps ticked${S.startedAt ? ` · cooking took ${mins < 1 ? "less than a minute" : mins + " min"}` : ""}</p></div>`;
    } else {
      const st = steps[page - 1];
      const isDone = S.done.has(st.id);
      const used = ingredientsInStep(st.text, ingredients);
      const secs = detectTimerSeconds(st.text);
      const next = steps[page];
      body = `<div class="row"><span class="stepnum ${isDone ? "ok" : ""}">${isDone ? "✓" : page}</span>
          <b class="${isDone ? "ok-text" : "accent"}">${isDone ? "Done" : "Now"}</b></div>
        <div class="steptext ${isDone ? "done" : ""}">${esc(st.text)}</div>
        ${used.length ? `<div class="small accent"><b>You'll need</b></div><div class="needs">${used.map((i) => `<div class="need">
          ${(i.media || [])[0] ? mediaTag(i.media[0]) : ""}<b>${esc(i.name)}</b>${i.amount ? `<span class="accent small">${esc(i.amount)}</span>` : ""}</div>`).join("")}</div>` : ""}
        ${(st.media || []).map((m) => mediaTag(m, "stepbig")).join("")}
        ${secs ? `<button data-timer="${secs}">⏱ Start ${fmtTimer(secs)} timer</button>` : ""}
        ${next ? `<div class="nextbox"><span class="small accent">Next</span><div>${esc(next.text)}</div></div>` : ""}`;
    }
    const st = page >= 1 && page <= steps.length ? steps[page - 1] : null;
    const bottom = overview ? "" : page === 0
      ? `<button class="primary huge-btn" data-go="1">${steps.length ? "Start step 1 →" : "Done"}</button>`
      : page === last
        ? `<button class="huge-btn" data-again>Cook again</button><button class="primary huge-btn" data-close>Close</button>`
        : S.done.has(st.id)
          ? `<button data-go="${page - 1}">←</button><button data-undo>Undo</button><button class="primary huge-btn grow" data-go="${page + 1}">${page === steps.length ? "Finish" : "Next step →"}</button>`
          : `<button data-go="${page - 1}">←</button><button class="okbtn huge-btn grow" data-complete>✓ ${page === steps.length ? "Done — finish!" : "Done — next step"}</button>`;

    el.innerHTML = `<div class="cook-panel">
      <header class="row"><b class="grow cook-title">${esc(n.title || "Cooking")}</b>
        <button class="icon" data-speak title="Read steps aloud">${speak ? "🔊" : "🔇"}</button>
        <button class="icon" data-ov title="All steps">☰</button>
        <button class="icon" data-x title="Close">✕</button></header>
      ${steps.length ? `<div class="bar"><span style="width:${(doneCount / steps.length) * 100}%"></span></div>
        <div class="small muted">${page === 0 ? `Get ready · ${steps.length} steps` : page === last ? "All done!" : `Step ${page} of ${steps.length} · ${doneCount} done`}</div>` : ""}
      <div class="cook-timer" hidden></div>
      <div class="cook-body">${body}</div>
      <footer class="row">${bottom}</footer></div>`;
    hydrateMedia(el);
    drawTimer();

    $("[data-x]", el).onclick = close;
    $("[data-speak]", el).onclick = () => { speak = !speak; draw(); if (speak && st) say(st.text); };
    $("[data-ov]", el).onclick = () => { overview = !overview; draw(); };
    $$("[data-go]", el).forEach((b) => (b.onclick = () => goTo(+b.dataset.go)));
    $("[data-complete]", el)?.addEventListener("click", () => complete(st));
    $("[data-undo]", el)?.addEventListener("click", () => { S.done.delete(st.id); draw(); });
    $("[data-close]", el)?.addEventListener("click", close);
    $("[data-again]", el)?.addEventListener("click", () => { cookSessions.delete(n.id); close(); openCookingMode(n, onClose); });
    $$("[data-ing]", el).forEach((c) => (c.onchange = () => { c.checked ? S.checked.add(c.dataset.ing) : S.checked.delete(c.dataset.ing); draw(); }));
    $$("[data-jump]", el).forEach((b) => (b.onclick = (e) => { if (e.target.matches("input")) return; goTo(+b.dataset.jump); }));
    $$("[data-tick]", el).forEach((c) => (c.onchange = () => { c.checked ? S.done.add(c.dataset.tick) : S.done.delete(c.dataset.tick); draw(); }));
    $("[data-timer]", el)?.addEventListener("click", (e) => startTimer(+e.currentTarget.dataset.timer));
  }
  draw();
}

// ---------- Read-only view (locked notes) ----------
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
  $("#clipperState").textContent = "";
  // With the clipper installed, show how to use it instead of how to install it.
  $("#clipperHow").hidden = !installed;
  $("#clipperInstall").hidden = installed;
  $("#bmLink").href = bookmarkletCode();
  $("#bmCode").value = bookmarkletCode();
  h.classList.add("open");
}

// ======================= Clips from the Chrome extension =======================

/** Saves one clip from the "All Notes Clipper" extension as a note. */
async function storeClipImage(c) {
  const blob = await (await fetch(c.image.dataUrl)).blob();
  const mime = c.image.mime || blob.type || "image/jpeg";
  const fileName = `${uuid()}.${extOf(c.image.name, mime)}`;
  await dbPut("media", { blob, mime }, fileName);
  return { fileName, name: c.image.name || fileName, mime };
}

/** The links a clip carries (one page, one link, or every open tab). */
function clipLinks(c) {
  if (c.kind === "tabs") {
    return (c.links || []).filter((l) => l.url).map((l) => ({
      id: uuid(), url: l.url,
      ...(l.title ? { preview: { url: l.url, title: l.title, description: "", siteName: domainOf(l.url), imageFile: "" } } : {}),
    }));
  }
  return c.url ? [{ id: uuid(), url: c.url }] : [];
}

/** Plain text for a clip, used when it's added to a note of another type. */
function clipText(c) {
  if (c.kind === "tabs") return (c.links || []).map((l) => `${l.title || domainOf(l.url)}\n${l.url}`).join("\n\n");
  if (c.kind === "selection" || c.kind === "article") return `${c.text || ""}\n— ${c.url}`;
  return [c.title, c.url, c.text].filter(Boolean).join("\n");
}

/** Adds a clip to a note you already have ("Save to" in the clipper). Returns false if it can't. */
async function appendClip(n, c) {
  if (!n || n.locked) return false;
  const isImage = (c.kind === "image" || c.kind === "screenshot") && c.image?.dataUrl;
  if (isImage && (n.type === "IMAGE" || n.type === "FILE")) {
    n.attachments = [...(n.attachments || []), await storeClipImage(c)];
  } else if (n.type === "LINK" && ["page", "link", "tabs"].includes(c.kind)) {
    n.links = [...(n.links || []), ...clipLinks(c)];
    if (c.text && c.kind !== "tabs") n.content = [n.content, c.text].filter(Boolean).join("\n");
  } else if (n.type === "CHECKLIST") {
    const lines = c.kind === "tabs" ? (c.links || []).map((l) => `${l.title || domainOf(l.url)} — ${l.url}`)
      : c.kind === "selection" ? [c.text || ""]
      : [`${c.title || domainOf(c.url)} — ${c.url}`];
    n.items = [...(n.items || []), ...lines.filter((t) => t.trim()).map((text) => ({ id: uuid(), text, checked: false }))];
  } else if (isImage) {
    return false; // pictures can't go into this kind of note; a new Image note is made instead
  } else {
    // Text, Code and the rest: add the clip as text at the end, keeping its formatting.
    const before = n.content || "";
    const gap = before ? "\n\n" : "";
    const offset = before.length + gap.length;
    n.content = before + gap + (c.kind === "article" ? `${c.text || ""}\n\n— ${c.url}` : clipText(c));
    if (n.type === "TEXT" && c.kind === "article") {
      n.spans = [...(n.spans || []), ...(c.spans || []).map((sp) => ({ ...sp, s: sp.s + offset, e: sp.e + offset }))];
    }
  }
  await saveNote(n);
  return true;
}

async function saveClip(c) {
  const title = (c.title || "").trim();
  const extra = { createdAt: c.createdAt || now() };
  if (c.targetId) {
    const target = notes.find((x) => x.id === c.targetId);
    if (await appendClip(target, c)) return target;
  }
  let n;
  if (c.kind === "selection") {
    n = newNote("TEXT", { ...extra, title: title || "Clip from " + domainOf(c.url), content: `${c.text || ""}\n\n— ${c.url}` });
  } else if (c.kind === "article") {
    const content = `${c.text || ""}\n\n— ${c.url}`;
    n = newNote("TEXT", { ...extra, title: title || domainOf(c.url), content, spans: (c.spans || []).filter((x) => x.e <= content.length && x.s < x.e) });
  } else if ((c.kind === "image" || c.kind === "screenshot") && c.image?.dataUrl) {
    n = newNote("IMAGE", {
      ...extra,
      title: title || "Image",
      attachments: [await storeClipImage(c)],
      content: c.url ? `From ${c.url}` : "",
    });
  } else if (c.kind === "tabs") {
    n = newNote("LINK", { ...extra, title: title || "Saved tabs", links: clipLinks(c), content: c.text || "" });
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

/** Tells the clipper which notes exist, so "Save to" can list them. Only titles and types leave this page. */
const postNotesIndex = debounce(() => {
  if (document.documentElement.dataset.allnotesClipper !== "1") return;
  const list = [...notes]
    .filter((n) => !n.locked)
    .sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt))
    .slice(0, 300)
    .map((n) => ({ id: n.id, type: n.type, title: (n.title || plainText(n).split("\n")[0] || "").slice(0, 80) }));
  window.postMessage({ type: "allnotes-notes-index", notes: list }, location.origin);
}, 800);

/** Receives waiting clips, saves each one once, and tells the extension which were saved.
 *  Batches are handled one after another, so a clip sent twice in quick succession is still saved once. */
let clipChain = Promise.resolve();
function receiveClips(clips) {
  clipChain = clipChain.then(() => receiveClipsNow(clips)).catch(() => {});
  return clipChain;
}
async function receiveClipsNow(clips) {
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
  if (e.source !== window || e.origin !== location.origin) return;
  if (e.data?.type === "allnotes-ext-clips") receiveClips(e.data.clips);
  if (e.data?.type === "allnotes-ext-hello") postNotesIndex();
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
    const type = b.dataset.type;
    const n = newNote(type, type === "FINANCE" ? { debts: [], currency: defaultCurrency() }
      : type === "EXPENSES" ? { expenses: [], budget: 0, currency: defaultCurrency() }
      : type === "COOKING" ? { recipe: { servings: 0, prepMinutes: 0, cookMinutes: 0,
          ingredients: [{ id: uuid(), amount: "", name: "", media: [] }], steps: [{ id: uuid(), text: "", media: [] }] } }
      : type === "REMINDER" ? { reminder: { at: defaultReminderTime(), repeat: "NONE", done: false } } : {});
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
      if ($("#formDialog").classList.contains("open")) $("#formDialog [data-cancel]")?.click();
      else if ($("#viewer").classList.contains("open")) $("#viewer").classList.remove("open");
      else if (editingId) closeEditor();
      else $("#help").classList.remove("open");
    }
  });
  setInterval(checkReminders, 30000);
  miniPlayer();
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
