import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lineWidths, reportKey, skeletonFor } from "./skeleton";
import type { View } from "../types";

test("every screen has a loading shape that looks like it", () => {
  assert.equal(skeletonFor("dashboard"), "today");
  assert.equal(skeletonFor("assistant"), "chat");
  assert.equal(skeletonFor("calendar"), "calendar");
  assert.equal(skeletonFor("inbox"), "chats");
  assert.equal(skeletonFor("inbox", true), "chat");
  assert.equal(skeletonFor("clients"), "list");
  assert.equal(skeletonFor("clients", true), "detail");
  assert.equal(skeletonFor("appointments", true), "detail");
  assert.equal(skeletonFor("automations"), "cards");
  assert.equal(skeletonFor("reports"), "report");
  assert.equal(skeletonFor("settings"), "form");
  assert.equal(skeletonFor("profile"), "menu");
  for (const view of ["staff", "services", "products"] as View[]) {
    assert.equal(skeletonFor(view), "list");
    // These pages have no page for one item.
    assert.equal(skeletonFor(view, true), "list");
  }
});

test("grey lines differ in width and stay the same on every draw", () => {
  const lines = lineWidths(6);
  assert.equal(lines.length, 6);
  assert.ok(new Set(lines).size > 3);
  assert.deepEqual(lineWidths(6), lines);
  assert.notDeepEqual(lineWidths(6, 1), lines);
  for (const w of lineWidths(20, 3)) assert.ok(w >= 40 && w <= 100);
  assert.deepEqual(lineWidths(0), []);
  assert.deepEqual(lineWidths(-2), []);
});

test("a report is kept under its tab and its dates", () => {
  assert.equal(reportKey("income", "2026-01-01", "2026-12-31"), "report:income:2026-01-01:2026-12-31");
  assert.notEqual(reportKey("income", "2026-01-01", "2026-12-31"), reportKey("bookings", "2026-01-01", "2026-12-31"));
  assert.notEqual(reportKey("income", "2026-01-01", "2026-03-31"), reportKey("income", "2026-01-01", "2026-12-31"));
});

const client = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(client, path), "utf8");

test("no screen says only \"Loading\" in plain text", () => {
  for (const file of ["app.tsx", "components/inbox.tsx", "components/reports.tsx", "components/settings.tsx", "components/automations.tsx", "components/appointment-payments.tsx"]) {
    assert.doesNotMatch(read(file), />\s*Loading(\.\.\.|…)\s*</, file);
  }
});

test("the grey shapes pulse, stand still for less motion, and tell a screen reader", () => {
  const styles = read("styles.css");
  assert.match(styles, /@keyframes bone-pulse/);
  const calm = styles.split("@media (prefers-reduced-motion: reduce)").slice(1).join("\n");
  assert.match(calm, /\.bone\s*\{\s*animation: none/);
  const shapes = read("components/skeletons.tsx");
  assert.match(shapes, /role="status"/);
  assert.match(shapes, /aria-busy="true"/);
  // Colors come from the tokens only.
  assert.doesNotMatch(shapes, /#[0-9a-f]{3,8}\b|\b(?:gray|slate|zinc|neutral)-\d/i);
});
