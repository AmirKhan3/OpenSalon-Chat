import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// The motion rules for the app, checked against the source so they do not slip back.
const root = join(import.meta.dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(tsx?|css)$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

const files = sources(root).map((path) => ({ path: path.slice(root.length + 1), text: readFileSync(path, "utf8") }));
const styles = files.find((file) => file.path === "styles.css")!.text;

const found = (pattern: RegExp) => files.filter((file) => pattern.test(file.text)).map((file) => file.path);

test("nothing eases in: a slow start makes the screen feel late", () => {
  // "ease-in-out" is fine. "ease-in" on its own is not, and neither is its curve.
  assert.deepEqual(found(/ease-in(?!-out)\b/), []);
  assert.deepEqual(found(/cubic-bezier\(0\.4, 0, 1, 1\)/), []);
});

test("no transition touches every property", () => {
  assert.deepEqual(found(/transition-all\b|transition:\s*all\b/), []);
});

test("the curves are shared names, set once", () => {
  for (const name of ["--ease-out", "--ease-in-out", "--ease-drawer"]) {
    assert.equal(styles.split(`${name}: cubic-bezier(`).length - 1, 1, name);
  }
  // Every other curve in the stylesheet goes through a name.
  assert.equal(styles.match(/cubic-bezier\(/g)!.length, 3);
});

test("menus use the pop animation, not class names with nothing behind them", () => {
  assert.deepEqual(found(/animate-in|animate-out|zoom-in-|slide-in-from-/), []);
  for (const name of ["dropdown-menu", "select", "tooltip"]) {
    const file = files.find((f) => f.path === join("components", "ui", `${name}.tsx`))!;
    assert.match(file.text, /\bpop origin-\(--radix-/, name);
  }
});

test("less motion still leaves a fade", () => {
  const calm = styles.split("@media (prefers-reduced-motion: reduce)").slice(1).join("\n");
  assert.match(calm, /sheet-fade-in/);
  assert.match(calm, /sheet-fade-out/);
  assert.match(calm, /typing-fade/);
});
