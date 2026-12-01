# Chrome Web Store submission: All Notes Clipper

Copy each part below into the matching field in the Chrome Web Store Developer Dashboard.

Upload this file: **allnotes-clipper-store.zip** (version 1.1.0). It is the same extension as the one in this folder, minus the
localhost addresses used for testing. Pro stays hidden until `config.js` has your Gumroad product ID.

---

## 1. Package
Dashboard → **Items** → **New item** → upload `allnotes-clipper-store.zip`.

## 2. Store listing

**Description** (the short summary comes from the manifest automatically)

```
Save anything from the web into All Notes with a shortcut or a right-click.

All Notes Clipper is the companion to the All Notes web app (https://jsn01000111.github.io/allnotes-web/), a free, private, all-in-one notes app that also merges with the All Notes phone app through backups.

ONE APP, EVERY KIND OF NOTE
• 📝 Text – bold, italic, underline, headings, lists, colors and highlights
• ☑️ Checklist – tick items off as you go
• 💻 Code – syntax colors, line numbers, detects the language, save as a file
• 🔗 Links – many links in one note, with titles and previews
• 🖼️ Photos – gallery with a full-screen viewer
• 🎬 Video – plays right inside the note
• 🎵 Audio – a playlist player: play all, shuffle, repeat, record from your mic, keeps playing while you browse
• 📎 Files – keep documents and any other file
• 🏦 Finance – loans and debts, payments, % paid, next due date, payoff estimate
• 🍲 Cooking – ingredients and steps with photos, plus a step-by-step cooking mode with timers
• 🧾 Expenses – quick add by category, monthly budget, totals, export to CSV
• ⏰ Reminder – date, time and repeat

WHAT THE CLIPPER SAVES
• Whole pages: title, address and your own note
• Selected text: highlight a paragraph, right-click → Save selected text to All Notes
• Links: right-click any link → Save link to All Notes
• Pictures: right-click an image → Save image to All Notes (turn on "Allow saving images" in the clipper settings to keep the picture itself)

HOW IT WORKS
• Press Alt+Shift+S (or right-click → More save options) to open the save window
• Add a title or note if you like, then press Save
• Click the toolbar icon to open All Notes and see everything you saved
• If All Notes isn't open, it opens quietly in the background for a moment, saves the clip, then closes
• Nothing is lost: clips wait safely until All Notes confirms they are saved

PRIVATE BY DESIGN
• Your notes stay in your own browser
• No account, no ads, no tracking, no analytics
• Nothing is sent to the developer or any third party

Saved pages become Link notes, selected text becomes Text notes, and pictures become Image notes. Export from All Notes any time and merge them into the All Notes phone app.
```

**Category:** Productivity → Workflow & Planning
**Language:** English

**Store icon (128×128):** `icons/icon128.png`
**Screenshots (1280×800), in this order:** `store-shot1.png` (every note type), `store-shot2.png` (edit a clip), `store-shot3.png` (right-click text), `store-shot4.png` (save highlighted text), `store-shot5.png` (built-in help).
**Small promo tile (440×280):** `store-promo-440x280.png`

**Official URL / Homepage:** https://jsn01000111.github.io/allnotes-web/
**Support URL:** https://github.com/jsn01000111/allnotes-web/issues

## 3. Privacy practices tab

**Single purpose**
```
Save the current web page, selected text, links and images into the user's All Notes notes app.
```

**Permission justifications**

| Permission | Justification to paste |
|---|---|
| activeTab | Reads the title and address of the current tab when the user presses the Alt+Shift+S shortcut or uses the right-click menu, so the page can be saved as a note. |
| scripting | Used together with activeTab to read the text the user has selected on the current page when they open the clipper, so they can save it as a note. |
| contextMenus | Adds right-click menu items: Save page, Save selected text, Save link and Save image to All Notes. |
| storage | Keeps saved clips in a local queue until the All Notes web app confirms it has stored them, and remembers the user's clipper settings. |
| unlimitedStorage | Saved pictures are kept in the local queue until All Notes receives them; several large pictures can go over the default storage limit. |
| Host permission (jsn01000111.github.io) | Runs a small script on the All Notes web app page only, to hand over the user's saved clips. It does not run on any other website. |
| Optional host permission (all URLs) | Only requested when the user taps "Allow saving images" (to download the picture they right-clicked) or activates a Pro license (to reach api.gumroad.com and check the license key). |
| Optional permission: tabs (version 1.1+) | Only requested when the user taps "Save all tabs", to read the titles and addresses of the tabs in the current window and save them as one note. |

**Remote code:** No, I am not using remote code.

**Data usage** (tick these)
- ☑ Website content (text, images and links the user chooses to save)
- ☑ Web history (the address of a page the user chooses to save)

Then tick all three certifications:
- ☑ I do not sell or transfer user data to third parties, outside of the approved use cases
- ☑ I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- ☑ I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** https://jsn01000111.github.io/allnotes-web/privacy.html

## 4. Distribution
- Visibility: **Public** (or **Unlisted** if only people with the link should find it)
- Regions: All regions
- Price: Free

## 5. Account tab (once per developer account)
Add a contact email and verify it. Submissions are blocked until it's verified.

## 6. Submit
Press **Submit for review**. Reviews usually take a few days. Asking for few permissions helps it pass faster.

## Selling Pro (version 1.1)

Version 1.1 adds **All Notes Clipper Pro**, a one-time purchase on Gumroad:
📑 save all tabs, 📸 screenshots (visible part or a selected area), 📰 full article text, ➕ add to an existing note.
Saving pages, selected text, links and images stays free.

1. Make a Gumroad account at gumroad.com and set up payouts (Settings → Payments: bank or PayPal).
2. **New product** → type **Digital product** → name "All Notes Clipper Pro", price e.g. $4.99. Publish it.
3. On the product's **Content** page: **Insert → License key**. Copy the **product ID** shown in that block.
4. In `extension/config.js` fill in:
   - `GUMROAD_PRODUCT_ID` = the product ID from step 3
   - `BUY_URL` = the product's link, e.g. `https://jsn01000111.gumroad.com/l/clipper-pro`
   - `PRICE_LABEL` = e.g. `$4.99 once`
5. Make the store zip again (ask Claude, or zip the extension folder without the localhost lines in manifest.json).
6. Dashboard → **Package → Upload new package**, update the description (Pro text below), then **Submit for review**.

Add this to the store description:

```
⭐ PRO (one-time purchase)
• Save all open tabs into one note
• Screenshots: the visible part of a page, or an area you select
• Save a full article's text to read offline
• Add clips to a note you already have
• All of these also from the right-click menu: Add to a note ▸, Save full article, Screenshot ▸, Save all tabs
Buy from the clipper's ⚙ settings, then paste your license key. One key works on up to 5 computers.
```

On the **Privacy** tab, also tick **Personally identifiable information** (the purchase email Gumroad returns is kept
in the extension), and add the justification for the **tabs** optional permission from the table above.

## After it's published
- The store gives the extension a new permanent ID. Nothing in the web app depends on that ID, so it keeps working.
- To update later: raise `"version"` in `manifest.json` (e.g. 1.0.1), make a new zip, then **Package → Upload new package**.
- Remove the unpacked test copy from `chrome://extensions` so you don't have two clippers.
