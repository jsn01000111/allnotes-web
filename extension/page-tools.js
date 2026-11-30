// Helpers shared by the save window and the right-click menu.
// extractArticle and areaPicker run inside the web page (Chrome copies them there), so they use nothing from outside.

/** Runs inside the web page: finds the main article and returns its headings, paragraphs and lists. */
export function extractArticle() {
  const SKIP = "nav,aside,footer,header nav,form,script,style,noscript,button,figure figcaption,[aria-hidden=true],.comments,#comments";
  const BLOCKS = "h1,h2,h3,h4,p,li,blockquote,pre";
  const visible = (el) => {
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden";
  };
  let root = document.querySelector("article [itemprop=articleBody]") || document.querySelector("[itemprop=articleBody]") ||
    (document.querySelectorAll("article").length === 1 ? document.querySelector("article") : null);
  if (!root) {
    // Pick the element whose direct paragraphs hold the most text.
    let best = null, bestScore = 0;
    for (const p of document.querySelectorAll("p")) {
      const parent = p.parentElement;
      if (!parent || parent.__scored) continue;
      parent.__scored = true;
      let score = 0;
      for (const c of parent.children) if (c.tagName === "P") score += c.innerText.trim().length;
      if (score > bestScore) { bestScore = score; best = parent; }
    }
    root = best?.closest("article,main,[role=main]") || best || document.querySelector("main") || document.body;
  }
  const blocks = [];
  let chars = 0;
  for (const el of root.querySelectorAll(BLOCKS)) {
    if (el.closest(SKIP) && !root.matches(SKIP)) continue;
    if (el.parentElement?.closest(BLOCKS) && root.contains(el.parentElement.closest(BLOCKS))) continue; // nested
    if (!visible(el)) continue;
    const text = el.innerText.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (!text) continue;
    const tag = el.tagName.toLowerCase();
    blocks.push({ type: /^h\d$/.test(tag) ? "heading" : tag === "li" ? "bullet" : "para", text });
    chars += text.length;
    if (chars > 150000) break;
  }
  const h1 = document.querySelector("h1")?.innerText.trim() || "";
  return { title: h1 || document.title, blocks };
}

/** Turns article blocks into note text plus formatting the same way the app stores it. */
export function articleToNote(a, url, note) {
  let text = "";
  let prev = null;
  const spans = [];
  const add = (s, k) => {
    if (text) text += k === "bullet" && prev === "bullet" ? "\n" : "\n\n";
    const start = text.length;
    text += s;
    if (k === "heading" || k === "bullet") spans.push({ k, s: start, e: text.length, v: 0 });
    prev = k;
  };
  if (note) add("📝 " + note, "para");
  a.blocks.forEach((b, i) => {
    if (i === 0 && b.type === "heading" && b.text === a.title) return; // already the note title
    add(b.text, b.type);
  });
  return { text, spans };
}

/** Runs inside the page: lets the user drag a box, then hands it to the extension. */
export function areaPicker(targetId) {
  if (document.getElementById("__allnotes_shot")) return;
  const layer = document.createElement("div");
  layer.id = "__allnotes_shot";
  layer.style.cssText = "position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:rgba(0,0,0,.25)";
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;border:2px solid #5b5bd6;background:rgba(91,91,214,.12);box-shadow:0 0 0 9999px rgba(0,0,0,.35);display:none";
  const tip = document.createElement("div");
  tip.textContent = "Drag to select an area · Esc to cancel";
  tip.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);background:#5b5bd6;color:#fff;font:600 14px system-ui;padding:8px 14px;border-radius:999px";
  layer.append(box, tip);
  document.documentElement.append(layer);
  let sx = 0, sy = 0, dragging = false;
  const done = () => { layer.remove(); removeEventListener("keydown", onKey, true); };
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); done(); } };
  addEventListener("keydown", onKey, true);
  layer.addEventListener("mousedown", (e) => {
    dragging = true; sx = e.clientX; sy = e.clientY;
    box.style.display = "block"; layer.style.background = "transparent"; tip.remove();
    Object.assign(box.style, { left: sx + "px", top: sy + "px", width: "0px", height: "0px" });
  });
  layer.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    Object.assign(box.style, {
      left: Math.min(sx, e.clientX) + "px", top: Math.min(sy, e.clientY) + "px",
      width: Math.abs(e.clientX - sx) + "px", height: Math.abs(e.clientY - sy) + "px",
    });
  });
  layer.addEventListener("mouseup", (e) => {
    if (!dragging) return;
    dragging = false;
    const rect = { x: Math.min(sx, e.clientX), y: Math.min(sy, e.clientY), w: Math.abs(e.clientX - sx), h: Math.abs(e.clientY - sy) };
    done();
    if (rect.w < 8 || rect.h < 8) return;
    // Wait two frames so the overlay is gone before the screenshot is taken.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      chrome.runtime.sendMessage({ type: "areaSelected", rect, viewportWidth: innerWidth, targetId });
    }));
  });
}
