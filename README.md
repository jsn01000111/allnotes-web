# All Notes — web version

The browser version of the **All Notes** Android app. Use it at work or on any computer,
save web pages with a bookmarklet, and **merge** your notes with the phone app.

- Works in Chrome, Edge, Firefox and Safari, on computers and phones
- Works offline after the first visit, and can be installed like an app (Chrome/Edge: ⊕ install icon in the address bar)
- Your notes stay **in your browser**. Nothing is sent to any server. GitHub only hosts the page.

## Put it on GitHub Pages (free, about 5 minutes)

1. Sign in at **github.com** → **+** (top right) → **New repository**.
   Name it `allnotes-web`, choose **Public**, click **Create repository**.
2. On the new repository page click **uploading an existing file**.
   Drag in **all the files from this folder** (`index.html`, `app.js`, `zip.js`, `styles.css`, `sw.js`,
   `manifest.webmanifest`, `icon.svg`, `.nojekyll`, `README.md`) → **Commit changes**.
3. Go to **Settings → Pages**. Under *Build and deployment* choose **Deploy from a branch**,
   branch **main**, folder **/ (root)** → **Save**.
4. Wait about 1 minute. Your app is at:
   **`https://jsn01000111.github.io/allnotes-web/`**

To update later, upload the changed files again (same names) and commit.

## Chrome extension

**Install from the Chrome Web Store:** https://chromewebstore.google.com/detail/dkaflcobibgncoecjgdliokbimfcaggp
: All Notes Clipper (recommended)

Save from any website into All Notes, in Chrome or Edge:

- **Alt+Shift+S** (or right-click → *More save options*): save the page with a title and note, or save the text you highlighted
- **Click the clipper icon** to open All Notes
- **Right-click**: *Save page*, *Save selected text*, *Save link*, *Save image* (the picture itself goes into an Images note)
- **⭐ Pro** (one-time purchase on Gumroad): save all open tabs into one note, screenshots (visible part or a
  selected area), full article text for offline reading, and "Save to" an existing note, all also in the right-click menu (Add to a note ▸, Screenshot ▸, …)
- Works even when All Notes isn't open: it opens it for a moment in the background, saves, and closes it.
  If you turn that off (⚙ in the popup), clips wait (a number shows on the icon) until you open All Notes.

**Install (local, no Web Store needed)**

1. Download **[allnotes-clipper.zip](https://jsn01000111.github.io/allnotes-web/allnotes-clipper.zip)** and unzip it.
2. Open `chrome://extensions` (Edge: `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped **allnotes-clipper** folder.
4. Click the 🧩 puzzle icon → 📌 pin **All Notes Clipper** to the toolbar.
5. To save pictures themselves: popup → ⚙ → **Allow saving images**.

Keep the unzipped folder where it is. Chrome loads the extension from it.
The extension's source is in the [`extension/`](extension) folder.

## The bookmarklet (works in any browser)

1. Open your All Notes web page → **❓ Help**.
2. Drag the **📌 Save to All Notes** button to your bookmarks bar.
   *(Phone or dragging doesn't work: tap **Copy**, make a new bookmark, paste the code as its address.)*
3. On any website, click the bookmark. A small window saves the page as a **Link note**,
   including any text you highlighted, then closes by itself.

The bookmarklet is made for **your** page address, so set it up from your own GitHub Pages link.

## Merge with the phone app

All Notes on the web and on the phone use the **same backup file**, a `.zip` with
`notes.json` plus a `media/` folder.

| Direction | On the source | On the destination |
|---|---|---|
| **Web → phone** | Web: **⬇ Export** (save the .zip, e.g. into Google Drive) | Phone: ☁ → **Import / restore backup** → pick the .zip → **Merge** |
| **Phone → web** | Phone: ☁ → **Save backup to Google Drive** | Web: **⬆ Import** → pick the .zip → **Merge** |

- **Merge** keeps notes that exist in only one place. When the same note was changed in both, the **newer** one wins.
- Merge does **not** delete. A note you delete on one side comes back if the other side still has it.
  Delete it in both places, or use **Replace all** once.
- The red number on **⬇ Export** shows how many notes changed in this browser since your last export.
- In Chrome/Edge, Export lets you pick the folder. If you use **Google Drive for desktop**, save straight
  into your Drive folder and the phone can import it right away.

## What you can do on the web

| Note type | On the web |
|---|---|
| Text | Create and edit, with **formatting** (bold, italic, underline, strikethrough, heading, bullets, colors, highlight). Formatting from the phone is kept |
| Checklist | Create, tick, add, remove, clear done |
| Code | Syntax colors like the app, line numbers, auto-detects the language when you paste, wrap long lines, bigger/smaller text, full screen, open a code file, save as file, Tab/Shift+Tab indent |
| Link | One or many links, paste several at once, ⋮ menu (open, copy, edit, move up/down, remove), copy all; previews made by the phone are shown |
| Images | Upload, gallery grid, full-screen viewer (← → or swipe), ⋮ menu (download, open, rename, move, delete) |
| Audio | A playlist player like the app: play all, shuffle, repeat all/one, seek, ⏮ ⏯ ⏭, rename and reorder tracks, record from the mic. Music keeps playing when you close the note (mini player at the bottom), and keyboard media keys work |
| Video / Files | Upload, play videos in the note, ⋮ menu (download, open, rename, move, delete) |
| Finance | Add, edit and delete loans and debts, record payments, payment history with undo, % paid, next due date, payoff estimate, currency |
| Cooking | Ingredients with photos, steps with photos and videos, paste a list of ingredients or steps, **Start cooking** mode (tick each step, timers, read aloud, screen stays on) |
| Expenses | Quick add by category, month view, category totals, monthly budget, edit and delete, export CSV |
| Reminder | Date and time, quick picks, repeat, mark done. Rings on the phone after import; browser notifications while the page is open |
| Locked notes | Content hidden until you tap "Show anyway" |

## Files

```
index.html            page layout
app.js                the app (notes, editors, import/export, bookmarklet)
zip.js                reads/writes backup .zip files (no libraries)
styles.css            light and dark design
sw.js                 offline support
extension/            All Notes Clipper (Chrome/Edge extension), STORE.md = Web Store submission notes
privacy.html          Privacy policy (used by the Chrome Web Store listing)
allnotes-clipper.zip  the extension, ready to download
manifest.webmanifest  install as an app
icon.svg              icon
.nojekyll             tells GitHub Pages to serve files as they are
```

## License

Copyright (c) 2026 jsn01000111. **All rights reserved.** See [LICENSE](LICENSE).
The code may be viewed but not copied, changed or reused without written permission.

## Privacy

Your notes stay in your browser. See the [privacy policy](https://jsn01000111.github.io/allnotes-web/privacy.html).
