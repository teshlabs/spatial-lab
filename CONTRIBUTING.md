# Working rules

- One idea per pull request. main always works.
- The engine is C++17 with no outside libraries and no browser code.
- Audio code never allocates, locks, reads files or waits.
- Every effect has a test with a known answer. Every bug fix gets a test that would have caught it.
- The same project file always renders the same WAV.
- Comments explain why. No emojis.
- Stems never leave the phone and never go into the repo.
- Third-party licences stay beside their files.
- UI: dark and warm, amber accents, touch targets of at least 40 px on a 915 by 412 screen, text of
  at least 14 px, plain words. Colours are named in `app/src/theme.css`. The one blue is the muted
  blue of bass sounds, which is never used for anything else.
- Textures and icons are drawn in `app/scripts/bake.mjs`. Run `npm run bake` after changing one.
- The README describes only what works today.
