# Fix: Use the JMP Live logo and favicons

**Type:** Fix
**Status:** verified
**Branch:** fix/use-the-jmp-live-logo-and-favicons

## The problem

The page draws its brand mark with text and CSS:

- the header has an orange "J" box plus "JMP LIVE" text ([Header.tsx](../../frontend/src/components/Header.tsx));
- the footer has "JMP LIVE" text ([Footer.tsx](../../frontend/src/components/Footer.tsx));
- [index.html](../../frontend/index.html) sets an empty tab icon (`<link rel="icon" href="data:,">`), so the browser tab
  shows a blank icon.

The user has added the real assets to `frontend/public/` (untracked so far):

- `jmp-live-512x171.png`, the JMP Live logo;
- `favicon.ico`, `favicon-16x16.png` and `favicon-32x32.png`;
- `apple-touch-icon.png`;
- also `logo-header.png` and the `android-chrome` icons, which this fix does not use.

## The fix

Vite already serves `frontend/public/` at the site root in dev, and copies it into `frontend/dist`, which production
serves with `express.static`. No server change is needed.

- **Header:** replace the "J" box and the "JMP LIVE" text with
  `<img src="/jmp-live-512x171.png" alt="JMP Live">`.
  - Size: `h-8 w-auto`, so it stays about 32 px tall, near the current mark.
  - Set `width`/`height` attributes so the layout doesn't shift while it loads.
  - The link keeps `aria-label="JMP Live home"`, its 40 px tap target and focus ring.
  - The "EuroLeague" label stays, still hidden below 640 px.
- **Footer:** replace the "JMP LIVE" text with the same image, smaller (`h-6 w-auto`), alt "JMP Live". The footer
  keeps `data-testid="footer"`.
- **Tab icon:** in `index.html`, replace the empty icon with links to:
  - `/favicon.ico`;
  - `/favicon-32x32.png` (sizes 32x32);
  - `/favicon-16x16.png` (sizes 16x16);
  - `/apple-touch-icon.png` (`rel="apple-touch-icon"`).
- **Assets tracked in git:** only the five files used (`jmp-live-512x171.png`, `favicon.ico`, the two favicon PNGs,
  `apple-touch-icon.png`). Committing them is what makes Render's build include them.
  - `logo-header.png` and the `android-chrome-*` icons stay untracked and unused.
  - Untracked files are still copied into a local build, but never reach Render.
  - A web app manifest (the only thing that would use the android icons) is out of scope.
- **Must not break:**
  - the header layout at 320, 375, 425, 768 and 1024 px;
  - the small-screens layout test (no overflow, 40 px tap targets);
  - both themes (the logo has its own dark pill and white outline, so it reads on both);
  - the production bundle without dev views.

## Build steps

- [x] 1. **Logo in header and footer, favicons in the tab.** Make the header, footer and `index.html` changes above,
  and track the five assets.
  - Update the browser test that checks the footer reads `JMPLIVE`: it now checks the footer shows the logo image
    (alt "JMP Live", loaded, so `naturalWidth > 0`).
  - Add a check that the header logo loads and the page links `/favicon.ico`, which also answers 200 from the
    production server.
  - **Done when:**
    - typecheck, lint and build pass;
    - `frontend/dist` contains the five assets;
    - the related browser tests pass, including the small-screens layout test;
    - a screenshot at 320 and 1024 px shows the logo in the header, with nothing overflowing.

## Verify

- `npm run typecheck`, `npm run lint`, `npm run build`, then `node --import tsx --test tests/browser.test.ts`.
- Manual: `npm run dev`, then open the page.
  - The tab shows the JMP icon.
  - The header and footer show the JMP Live logo in both themes.
  - At a narrow phone width the header still fits on one line.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3630,"specSha256":"53658131119f7ad6d2648e84e77b5b5b648b4ada907735cf5f88854026f2dc26","branch":"refs/heads/fix/use-the-jmp-live-logo-and-favicons","head":"d7120bcd950630cf525c55b30f2f09ac1521610e","baseRef":"refs/heads/main","baseCommit":"d7120bcd950630cf525c55b30f2f09ac1521610e","sourceTree":"313b4f55ba8160ad3e63081c870130e8f16b45c6","landing":"local-merge","absentOptional":[]} -->
