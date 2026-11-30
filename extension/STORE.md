# Chrome Web Store submission: All Notes Clipper

Copy each part below into the matching field in the Chrome Web Store Developer Dashboard.

Upload this file: **allnotes-clipper-store.zip**. It is the same extension as the one in this folder, minus the
localhost addresses used for testing.

---

## 1. Package
Dashboard → **Items** → **New item** → upload `allnotes-clipper-store.zip`.

## 2. Store listing

**Description** (the short summary comes from the manifest automatically)

```
Save anything from the web into All Notes with one click.

All Notes Clipper is the companion to the All Notes web app (https://jsn01000111.github.io/allnotes-web/), a private, all-in-one notes app that also syncs with the All Notes phone app through backups.

WHAT YOU CAN SAVE
• Whole pages: title, address and your own note
• Selected text: highlight a paragraph, right-click → Save selected text to All Notes
• Links: right-click any link → Save link to All Notes
• Pictures: right-click an image → Save image to All Notes (turn on "Allow saving images" in the clipper settings to keep the picture itself, not just its address)

HOW IT WORKS
• Click the toolbar button or press Alt+Shift+S
• Add a title or note if you like, then press Save
• Clips go straight into All Notes. If All Notes isn't open, it opens quietly in the background for a moment, saves the clip, then closes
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
**Screenshots (1280×800):** `store-shot1.png`, `store-shot2.png`, `store-shot3.png`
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
| activeTab | Reads the title and address of the current tab when the user clicks the toolbar button or uses the shortcut, so the page can be saved as a note. |
| scripting | Used together with activeTab to read the text the user has selected on the current page when they open the clipper, so they can save it as a note. |
| contextMenus | Adds right-click menu items: Save page, Save selected text, Save link and Save image to All Notes. |
| storage | Keeps saved clips in a local queue until the All Notes web app confirms it has stored them, and remembers the user's clipper settings. |
| unlimitedStorage | Saved pictures are kept in the local queue until All Notes receives them; several large pictures can go over the default storage limit. |
| Host permission (jsn01000111.github.io) | Runs a small script on the All Notes web app page only, to hand over the user's saved clips. It does not run on any other website. |
| Optional host permission (all URLs) | Only requested when the user taps "Allow saving images". It lets the extension download the picture the user right-clicked so the image itself is saved, not just its address. |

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

## After it's published
- The store gives the extension a new permanent ID. Nothing in the web app depends on that ID, so it keeps working.
- To update later: raise `"version"` in `manifest.json` (e.g. 1.0.1), make a new zip, then **Package → Upload new package**.
- Remove the unpacked test copy from `chrome://extensions` so you don't have two clippers.
