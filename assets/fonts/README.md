# Fonts

`app.config.ts` embeds every `.ttf` and `.otf` in this folder (the top level only) into the native projects. The
family name of each is the file name without the extension, and each file's PostScript name is the same, so iOS and
Android resolve the same string.

| File | Family | Used for | Licence |
|---|---|---|---|
| `QuicheSans-Medium.otf` | `QuicheSans-Medium` | The brand serif: the large screen title and the Home greeting, through the `largeTitle` role, and nothing else | Purchase-only; the owner confirms it before any store build |
| `Roboto-Regular.ttf` | `Roboto-Regular` | Body and reading text (400) | SIL Open Font Licence 1.1 |
| `Roboto-Medium.ttf` | `Roboto-Medium` | Labels, buttons, row titles, small print (500) | same |
| `Roboto-SemiBold.ttf` | `Roboto-SemiBold` | Titles, amounts and counts, emphasis (600) | same |

`Roboto-OFL.txt` is the licence text of the three Roboto files, copied from the Roboto 3 repository.

## Where the Roboto files come from

Roboto v3.016 from the official release at `googlefonts/roboto-3-classic` (the `android/` build).

- `Roboto-Regular.ttf` and `Roboto-Medium.ttf` are the release's static files, unchanged.
- The release has no static SemiBold, so `Roboto-SemiBold.ttf` was cut from the release's variable font
  (`android/Roboto[ital,wdth,wght].ttf`) at weight 600, width 100, upright, with fontTools' `instancer` and its
  `updateFontNames` option. Its names are family "Roboto SemiBold", PostScript "Roboto-SemiBold", weight class 600.

To redo it: `instancer.instantiateVariableFont(font, {"wght": 600, "wdth": 100, "ital": 0}, updateFontNames=True)`.

Digits are equal-width by default in these files (the `tnum` feature is also present), so amounts line up.

## The licence note

The task asked for an Apache-2.0 licence file. Current Roboto (version 3, the only one with a SemiBold) is published
under the SIL Open Font Licence 1.1 (`ofl/roboto` in Google Fonts; the font files carry the same text in their name
table). The file in this folder is the licence that matches the files that ship. Both licences allow bundling in an app.

## Retired

`retired/` holds `Mallory-Light.ttf` and `Mallory-Medium.ttf`, the UI faces before build 209. Nothing loads them and
`app.config.ts` does not embed them (it reads this folder's top level only). Mallory needed an app licence; keep the
files only until the owner decides whether to delete them.
