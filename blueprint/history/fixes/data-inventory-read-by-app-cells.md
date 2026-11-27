# Fix: Data inventory read-by-app cells

**Type:** Fix
**Status:** verified
**Branch:** fix/data-inventory-read-by-app-cells
**Fixes:** F-19

## The problem

`docs/data-inventory.md` lines 282, 291, and 292 are the play-by-play rows `Rows[].FASTBREAK`,
`Rows[].POINTS_OFF_TURNOVER`, and `Rows[].SECOND_CHANCE`. They were hand-edited to mark the three play context flags as
read by the app, and each now ends `|  || yes |`.

- That makes 8 cells against the table's 7-column header (line 274).
- GitHub-style Markdown drops the extra cell, so the "Read by app" column still renders empty for these three fields:
  the defect F-19 names.
- The rows also no longer match what the generator writes. `table()` in `backend/scripts/inventory.ts:89` joins cells
  with `' | '`, so an empty "Always empty" cell followed by "yes" is `|  | yes |`, as on the 170 other rows that end that
  way.

The test half of F-19 is already repaired: `tests/inventory.test.ts` asserts the three flags are read.

## The fix

- On those three lines, replace `|  || yes |` with `|  | yes |`.
- Change nothing else in the document. A full `npm run inventory` rerun is not possible: the original input folders are
  no longer on this machine, and a rerun from other games would rewrite the whole document.
- No code or test changes.

## Build steps

- [x] **1. Repair the three rows.** Edit `docs/data-inventory.md:282,291,292`; mark F-19 `fixed` in
      `blueprint/context/findings.md`.
      **Done when:**
      - no line in the file contains `||`;
      - every row of that table has 8 pipes, like its header;
      - the three rows end `|  | yes |`;
      - `git diff` shows only those three lines changed;
      - `node --import tsx --test tests/inventory.test.ts` passes.

## Verify

- `grep -n "||" docs/data-inventory.md` prints nothing.
- In GitHub's rendering of the file, or any Markdown preview, the three rows show "yes" under "Read by app".
- `node --import tsx --test tests/inventory.test.ts` passes.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":1989,"specSha256":"93e4504074057da5872a391b678828d7a0e4dff9f5c90baf1d10f4144a7bb6d8","branch":"refs/heads/fix/data-inventory-read-by-app-cells","head":"03dc2ffdf7a27a50da714235334427f61ec00d5f","baseRef":"refs/heads/main","baseCommit":"03dc2ffdf7a27a50da714235334427f61ec00d5f","sourceTree":"31d86b17093d8f26f1d28bc0204a5214dafa5cf3","landing":"local-merge","absentOptional":[]} -->
