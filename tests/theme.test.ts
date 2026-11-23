import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_THEME, THEME_KEY, THEMES, otherTheme, parseTheme } from "../frontend/src/lib/theme.ts";

test("parseTheme keeps a theme name and falls back to dark for anything else", () => {
  assert.equal(parseTheme("light-euroleague"), "light-euroleague");
  assert.equal(parseTheme("dark-euroleague"), "dark-euroleague");
  for (const value of [null, undefined, "", "light", "Light-Euroleague", " dark-euroleague"]) assert.equal(parseTheme(value), DEFAULT_THEME);
  assert.equal(DEFAULT_THEME, "dark-euroleague");
});

test("otherTheme switches between the two themes", () => {
  assert.equal(otherTheme("dark-euroleague"), "light-euroleague");
  assert.equal(otherTheme("light-euroleague"), "dark-euroleague");
});

test("index.html's pre-paint script uses the same storage key and theme names", () => {
  const html = readFileSync(new URL("../frontend/index.html", import.meta.url), "utf8");
  assert.ok(html.includes(JSON.stringify(THEME_KEY)), "storage key");
  for (const theme of THEMES) assert.ok(html.includes(JSON.stringify(theme)), theme);
});

test("index.css defines both themes, dark as the default", () => {
  const css = readFileSync(new URL("../frontend/src/index.css", import.meta.url), "utf8");
  for (const theme of THEMES) assert.match(css, new RegExp(`name: "${theme}";`));
  assert.match(css, /name: "dark-euroleague";\s+default: true;/);
});
