import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseTheme, resolveTheme, THEME_CHOICES, THEME_COLORS, THEME_KEY } from "./theme.ts";

test("the choices are Auto, Light and Dark, in that order", () => {
  assert.deepEqual(THEME_CHOICES.map((c) => c.value), ["system", "light", "dark"]);
  assert.deepEqual(THEME_CHOICES.map((c) => c.label), ["Auto", "Light", "Dark"]);
});

test("a saved choice is read back, and anything else means follow the device", () => {
  assert.equal(parseTheme("light"), "light");
  assert.equal(parseTheme("dark"), "dark");
  for (const raw of [null, undefined, "", "system", "Dark", "blue", 1, {}]) assert.equal(parseTheme(raw), "system");
});

test("Auto follows the device", () => {
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("system", false), "light");
});

test("Light and Dark win over the device", () => {
  for (const systemDark of [true, false]) {
    assert.equal(resolveTheme("light", systemDark), "light");
    assert.equal(resolveTheme("dark", systemDark), "dark");
  }
});

test("the first-paint script in index.html uses the same key and colors", () => {
  const page = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
  assert.ok(page.includes(`localStorage.getItem("${THEME_KEY}")`));
  assert.ok(page.includes(THEME_COLORS.light));
  assert.ok(page.includes(THEME_COLORS.dark));
  assert.ok(page.indexOf("data-theme") < page.indexOf('type="module"'), "the theme is set before the app loads");
});

test("the browser bar colors match the page background in styles.css", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
  assert.ok(dark.includes(`--background: ${THEME_COLORS.dark};`));
  assert.ok(css.slice(0, css.indexOf(':root[data-theme="dark"]')).includes(`--background: ${THEME_COLORS.light};`));
});
