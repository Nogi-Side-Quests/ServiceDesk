# Customizing (no rebuild)

On start, DeskLite looks for a `ui` folder next to the exe. Any of `index.html`, `style.css`, `app.js` found there replaces the built-in copy. Delete the folder (or the file) to go back.

Always start from the **current** files in this repo's `ui/`, not from `legacy/v4`: v4's `app.js` lacks the v5 fixes.

## Colors
Settings › Appearance has two independent choices: **color set** (סגול / שחור-לבן / ניטרלי, saved as `palette`) and **display mode** (בהיר / מאוזן / כהה, saved as `theme`): 9 combinations.

All colors are CSS variables at the top of `style.css`. Purple is the default: `:root` (light), `:root[data-theme="mid"]`, `:root[data-theme="dark"]`. The other sets override them: `:root[data-palette="gray"]`, `…[data-palette="gray"][data-theme="mid"]`, `…[data-theme="dark"]`, and the same for `neutral`. To add a set: copy the three gray blocks, rename the palette, add a button in `viewSettings()` (`pbtns`) and the name in `applyPalette()`.

| Variable | Used for |
| --- | --- |
| `--hdr` | Top bar |
| `--purple`, `--purple-dark` | Buttons, charts, status ribbon, hover |
| `--purple-soft` | Soft backgrounds, table headers |
| `--accent` | Line under the top bar, card title markers, active nav item |
| `--bg`, `--surface`, `--field` | Page, cards, inputs |
| `--text`, `--muted`, `--title`, `--link` | Text |

The Cellcom-purple palette in use (team copy):

```css
:root { --purple:#6a2c91; --purple-dark:#4b1d6b; --purple-soft:#f2ecf8; --line:#d8cce6; --text:#2a2233; --muted:#6c6278; --bg:#f3eff7; --link:#6a2c91; --accent:#c86dd7; --hover:#e6dbf1; --title:#3a1a55; --hdr:#5b2d90; --navbg:#faf8fc; --navtext:#2a2233; --kbd:#ece6f2; --col:#ebe4f3; }
:root[data-theme="mid"] { --purple:#5b2d90; --purple-dark:#43206b; --purple-soft:#cfc2df; --line:#9b88b5; --text:#1e1528; --muted:#4b3d5c; --bg:#b9aacb; --link:#4a1f78; --accent:#d77be6; --surface:#ddd3e8; --field:#f4f0f8; --hover:#c6b6d9; --title:#2a1342; --hdr:#3f1f66; --navbg:#cbbddc; --navtext:#1e1528; --kbd:#c6b6d9; --col:#c0b0d4; }
:root[data-theme="dark"] { --purple:#9b5fd0; --purple-dark:#7a43ad; --purple-soft:#241a30; --line:#3a2c4b; --text:#ece6f3; --muted:#a898bb; --bg:#130e1a; --link:#c9a6ff; --accent:#d77be6; --surface:#1c1526; --field:#130e1a; --hover:#2f2340; --title:#e3d4f5; --hdr:#2a1640; --navbg:#17111f; --navtext:#e3d8f0; --kbd:#2f2340; --col:#17111f; }
```
(Only the color variables are listed; keep the others from the file.)

## Ticket form card order
In `app.js`, the ticket form is built from cards appended in order (search `root.appendChild(basics)` / `dumpCard`). Team order: **פרטי הקריאה → INFODUMP →** customer, identifiers, infrastructure, handoff, details:

```js
root.appendChild(basics);
root.appendChild(dumpCard);
[cust, ids, infra, handoff, details].forEach(function (c) { root.appendChild(c); });
```

## Other common edits
- Teams list: `var TEAMS = [...]` in `app.js`.
- Statuses: `var STATUSES = [...]` (the ribbon, board and charts follow it).
- Footer / version text: search `גרסה`.
