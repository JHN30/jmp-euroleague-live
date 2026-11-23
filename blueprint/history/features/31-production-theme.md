# Feature: Production theme

**From build-plan:** feature 31
**Build attempt:** 1
**Branch:** feature/production-theme
**Status:** verified

## Goal

Make the demo look like the main JMP app by using its daisyUI themes and shared base styles.

- **Themes:** both production themes, `dark-euroleague` (the default) and `light-euroleague`, with a header toggle between them.
- **Type:** the same fonts and type roles as production.
- **Stylesheet:** the user's fresh copy of the main project's `index.css` (untracked at the repo root) is the source. Only what the demo uses is taken from it.
- **Unchanged:** the layout and every behavior.

## Design reference

- **Source:** the root `index.css`, the main project's current stylesheet (75 kB, supplied 2026-11-23).
  - It defines two `@plugin "daisyui/theme"` blocks (`dark-euroleague` with `default: true`, and `light-euroleague`).
  - It sets `--font-display` (Barlow Condensed) and an Inter Variable root font, with `--weight-display: 700`.
  - It holds the `.app-shell` glow layer and the type roles (`.page-title`, `.panel-title`, `.subhead`, `.eyebrow`, `.micro-label`, `.stat-value`).
- **End of the feature:** it replaces the older `reference/production-index.css`, the design reference named in `coding-standards.md`. After that the root copy no longer exists.

## In scope

1. **daisyUI and the themes.**
   - Add `daisyui` (main project: `^5.7.39`) to `frontend/` and load it with `@plugin "daisyui"`.
   - Copy both theme blocks verbatim. That includes the custom `--color-rank-leader*` colors and the `--glow-*` strengths.
   - These replace the demo's hand-copied `@theme` color and radius tokens. The utility names (`bg-base-100`, `text-primary`, `rounded-box`, …) stay the same.
   - The surfaces now follow production's order: panels (`base-100`) are lighter than the page (`base-200`), and borders (`base-300`) are lighter again.
2. **Shared base styles from production, as written there:**
   - the `:root` font stack and `--weight-display`;
   - `html` and `body`;
   - `button { cursor: pointer }` (the demo's `select` cursor rule is kept);
   - `.app-shell` and its fixed `::before` glow layer, which replaces the demo's glow and grid texture;
   - `.panel`, `.muted`, and the theme-aware scrollbars (including the thumb's hover);
   - `.data-table-sticky`, plus its `thead` z-index rule.
3. **Type, as in production.**
   - **Fonts:** Inter Variable for text (`@fontsource-variable/inter`) and Barlow Condensed 700 for display (`@fontsource/barlow-condensed`). Both use the main project's `^5.3.0` and are imported in `frontend/src/main.tsx`.
   - **Type roles:** the production role classes in `@layer components`.
   - **Weight 900:** every demo heading or big number that uses `font-black` takes a production role:
     - the page title → `.page-title`;
     - panel and section headings → `.panel-title`;
     - standalone scores and big numbers → `.stat-value` plus a size utility;
     - small emphasized labels → `font-bold` or `font-extrabold`.
   - **Existing classes:** `.eyebrow` and `.micro-label` take production's definitions (weight 700, tracking 0.06em).
4. **No class-name collisions with daisyUI.**
   - The demo's own classes must not match a daisyUI component class.
   - Two known collisions are renamed:
     - the tab buttons' `.tab`, in `Tabs.tsx` and `toggleClass` in `lib/styles.ts`, becomes `.strip-tab`;
     - the SVG `<line className="divider">` in `Evolution.tsx`, with its `.viz-svg .divider` rule, becomes `.period-divider`.
   - The tab strips keep their exact look and sizes.
   - `.stat-value` is the one deliberate shared name. Production defines it over daisyUI's stat component, and the demo uses production's definition.
   - daisyUI's unused stat component is excluded (`exclude: stat`). Its `.stat-value` rule sits in the utilities layer and would otherwise override production's role, found during step 3.
5. **Theme toggle in the header.**
   - A button switches between dark and light. It shows a moon in the dark theme and a sun in the light one, using Tabler icons (`@tabler/icons-react`, main project `^3.49.0`).
   - Its accessible name says what it does ("Switch to light theme" / "Switch to dark theme"), and its `title` says the same.
   - It sets `data-theme` on `<html>` and stores the choice in `localStorage` under `jmp-live-theme`.
   - A small inline script in `frontend/index.html` applies a stored valid choice before the page draws, so there is no flash.
   - With nothing stored, an invalid value, or storage that throws, the page uses the dark default.
   - The toggle works in playback and live, on every view.
6. **Docs and cleanup.**
   - Replace `reference/production-index.css` with the root `index.css`, then delete the root copy.
   - Update the header comment in `frontend/src/index.css`.
   - Update `coding-standards.md` § Styling and Project Structure: daisyUI is in use, both themes and the toggle exist, the type roles apply, and `.strip-tab` is the tab button class.
   - Update the README if it describes styling.

## Out of scope

- **Production rules for pages the demo does not have:** standings, fixtures, KPI strips, race, site nav, form board, explained tables, and so on. The demo keeps its own `.viz-svg`, tab-strip, and animation rules.
- **Adopting daisyUI components:** for example replacing the demo's tab strips with daisyUI `tabs`, or using `btn` or `badge`.
- **Theme behavior beyond the toggle:** no switch to follow the OS preference, and no change to the `theme-color` meta tag.
- **Layout changes, phone layout work, and other main-project libraries** (TanStack Query, Zustand, Router, Motion, Chart.js).
- **Backend changes.**

## Build loop

- `workflow.stepReview: feature`: build every step, then present one review packet.
- `workflow.checkpointCommits: disabled`.
- While iterating, run the narrowest check: `npm run typecheck`, `npm run lint`, `npm run build`, or a single test file.
- Run the full gate once at the end. No Verify command is declared, so the gate is `npm run typecheck`, `npm run lint`, `npm run build`, then `npm test`, which includes the browser tests.
- `/complete` makes the feature commit.

## Build steps

- [x] 1. **daisyUI themes and base styles.**
  - Add `daisyui` to `frontend/package.json` devDependencies and install it from the root.
  - In `frontend/src/index.css`, replace the `@theme` tokens with `@plugin "daisyui"`, the two theme blocks, and production's `@theme { --font-display }`.
  - Bring over the In scope 2 base rules as production writes them.
  - Remove the demo's `color-scheme: dark`, `--font-sans`, and body color rules, which the theme and `:root` now provide.
  - Keep every demo-only rule.
  - **Done when:**
    - `npm run build` passes;
    - in the built page, `getComputedStyle(document.documentElement)` reports `--color-base-100` as production's `oklch(20.5% 0.02 250)`;
    - the `.app-shell::before` glow is present;
    - `npm run typecheck` and `npm run lint` pass.
- [x] 2. **Remove the collisions.**
  - Rename `.tab` to `.strip-tab` in `Tabs.tsx`, `lib/styles.ts` (`toggleClass`), and the `.tab-strip` rules in `index.css`.
  - Rename the SVG `divider` to `period-divider` in `Evolution.tsx` and `index.css`.
  - Then check each view (Dashboard, every detail page and tab, the game strip) in a headless browser. Collect every class on every element, and intersect them with the class selectors in the built CSS that come from daisyUI. Only `stat-value` may remain, and only after step 3.
  - Record the scan's result in the review packet.
  - **Done when:**
    - the scan finds no unintended shared class;
    - the tab strips' measured heights and paddings match before and after (44 px level 1, 32 px level 2);
    - `npm run lint` passes.
- [x] 3. **Production type.**
  - Add the two font packages to `frontend/package.json` dependencies and import Inter Variable and Barlow Condensed 700 in `main.tsx`.
  - Add the production type-role classes, and replace `.eyebrow` and `.micro-label` with production's definitions.
  - Go through each `font-black` site in `frontend/src/components` (Header, Scoreboard, charts, TeamComparisonTab, OverviewTab, events, ZoneCourt, TopPerformers, TeamShooting, RotationsTab, PbpRow, KeyPlayers, GameStrip, GameFlowTab, Footer, DetailPage, BoxScoreTab). Assign each one its role from In scope 3, and keep the sizes it has today.
  - **Done when:**
    - no `font-black` remains in `frontend/src`;
    - the built `frontend/dist` contains the Inter and Barlow Condensed woff2 files;
    - the browser's computed `font-family` of the dashboard score starts with "Barlow Condensed";
    - `node --import tsx --test tests/browser.test.ts` passes, which includes the dashboard's one-screen fit checks.
- [x] 4. **Theme toggle.**
  - Add `frontend/src/lib/theme.ts`, a pure helper with no DOM access:
    - the two theme names;
    - the storage key;
    - `parseTheme(value)`, which returns the stored theme, or `dark-euroleague` for null or unknown values;
    - `otherTheme(theme)`.
  - Add a `ThemeToggle` component in `Header.tsx`, or its own file in `components/` if fast refresh needs that.
    - Its first state comes from `document.documentElement.dataset.theme`, read through `parseTheme`.
    - On click it sets the attribute and stores the choice, catching storage errors.
  - Add the inline pre-paint script to `frontend/index.html`, using the same key and values.
  - Add `@tabler/icons-react` to dependencies.
  - Tests:
    - **Unit** (`tests/theme.test.ts`): `parseTheme` and `otherTheme`.
    - **Browser:** default dark with no stored value; a click switches `data-theme` to `light-euroleague` and changes the body's computed background; the choice survives a reload; an invalid stored value falls back to dark.
  - **Done when:** the unit test and the browser test pass, and `npm run lint` passes.
- [x] 5. **Docs and cleanup.**
  - Move the root `index.css` over `reference/production-index.css` so the reference is current. The root file no longer exists.
  - Update the `frontend/src/index.css` header comment, `coding-standards.md` (Styling and Project Structure), and the README if it describes styling.
  - **Done when:**
    - `git status` shows no root `index.css`;
    - `reference/production-index.css` is byte-identical to the supplied copy;
    - the docs name daisyUI, both themes, the toggle, and `.strip-tab`;
    - the full gate passes: `npm run typecheck`, `npm run lint`, `npm run build`, `npm test`.

## Files / areas

- `frontend/package.json` and the root `package-lock.json`: `daisyui`, `@fontsource-variable/inter`, `@fontsource/barlow-condensed`, `@tabler/icons-react`.
- `frontend/src/index.css`: themes, base, type roles, renamed tab and divider rules.
- `frontend/src/main.tsx`: font imports.
- `frontend/index.html`: the pre-paint theme script.
- `frontend/src/lib/theme.ts` (new) and `frontend/src/lib/styles.ts` (`toggleClass`).
- `frontend/src/components/Tabs.tsx`, `Evolution.tsx`, `Header.tsx`, and the `font-black` sites listed in step 3.
- `tests/theme.test.ts` (new) and `tests/browser.test.ts`.
- `reference/production-index.css`, the root `index.css` (removed), `blueprint/context/coding-standards.md`, and `README.md`.

## Data / contracts

- **`data-theme` on `<html>`:** `dark-euroleague` or `light-euroleague`. With no attribute, the page uses `dark-euroleague`, daisyUI's `default: true` theme.
- **Storage:**
  - key `jmp-live-theme` in `localStorage`;
  - value is exactly one of the two theme names;
  - anything else is ignored;
  - read and write failures are caught and fall back to the default;
  - per browser only, and not sent to the server.
- **No API, server, or SSE changes.**

## Testing

- **Unit:** `tests/theme.test.ts` runs under `npm test`.
- **Browser:** additions in `tests/browser.test.ts`. The suite skips without Chrome, Edge, or Chromium. The existing fit and layout checks guard against the font change.
- **Collision scan (step 2):** a one-time implementation check. Its result goes in the review packet; it is not a permanent test.
- **Visual parity with the main app:** not automated. The user compares both themes by eye. Screenshots of the dashboard in each theme go in the review packet when the browser is available.

## Notes for the AI

- Copy theme values verbatim from the supplied file. Do not retune colors to keep the demo's old look; the change in surface order is intended.
- daisyUI 5 also adds root base rules: the root background and text color, and scrollbar color. Production lives with them, so keep them, and let the demo's `body` and `.app-shell` backgrounds win as they do in production.
- Keep demo-only rules in `@layer components` as they are today. Production's type roles also live in `@layer components`, so a call-site utility still wins over them.
- **`font-black` reassignment:** keep each element's size, letter-spacing, and color utilities. Only the weight and face change. If a fit check fails, adjust spacing, not the layout.
- **Imports:** the fonts are CSS imports bundled by Vite into `frontend/dist/assets`, which `express.static` serves in production. Tabler icons are imported per icon (`IconSun`, `IconMoon`).
- **The inline script must stay tiny:** a classic script wrapped in `try`/`catch`. The theme names and key also appear there, and the browser test covers that they match `lib/theme.ts`.
- **Toggle sizing:** use `focusRing` from `lib/styles.ts`, and give the button at least 36 px of height so it does not grow the header.
- **Root `index.css`:** it is user input. Do not stage it until step 5 moves it to `reference/`.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":13646,"specSha256":"2b6ce251f4b360f0ba4079332ae09d2702d31e983aba7e7e5b2dcfd1902ae7df","branch":"refs/heads/feature/production-theme","head":"013cff37b513171155bcb284620561abf1cde832","baseRef":"refs/heads/main","baseCommit":"013cff37b513171155bcb284620561abf1cde832","sourceTree":"9153dacc6012c8999839e523db28ed508cdc277f","landing":"local-merge","absentOptional":[]} -->
