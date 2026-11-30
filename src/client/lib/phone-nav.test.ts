import assert from "node:assert/strict";
import { test } from "node:test";
import { backFor, hasPageHead, boldParts, letterDelays, PHONE_TABS, plainPreview, PROFILE_GROUPS, screenFor, scrollsWithPage, chatHeading, shouldResetScroll, startsNewMoment, swipeEnd, swipeKind, tabFor, tabPill, tidyChatText, tollyHint, tollyHints } from "./phone-nav.ts";
import { parseRoute } from "../hooks/use-router.ts";

test("the tabs are the assistant, the calendar, the inbox and the profile", () => {
  assert.deepEqual(PHONE_TABS.map((t) => t.key), ["agent", "calendar", "inbox", "profile"]);
  assert.equal(PHONE_TABS[3].path, "/profile");
  assert.equal(PHONE_TABS[0].path, "/assistant");
  assert.equal(PHONE_TABS[0].label, "Home");
  assert.equal(PHONE_TABS[1].path, "/calendar");
});

test("a phone opens on the main chat, a wide screen on the Home page", () => {
  assert.equal(screenFor("dashboard", true, true), "assistant");
  assert.equal(screenFor("dashboard", true, false), "dashboard");
  // The Home page still opens at /dashboard.
  assert.equal(screenFor("dashboard", false, true), "dashboard");
  for (const isPhone of [true, false]) {
    assert.equal(screenFor("calendar", false, isPhone), "calendar");
    assert.equal(screenFor("assistant", false, isPhone), "assistant");
  }
});

test("each screen lights up the right tab", () => {
  assert.equal(tabFor("assistant"), "agent");
  assert.equal(tabFor("dashboard"), "agent");
  assert.equal(tabFor("calendar"), "calendar");
  assert.equal(tabFor("inbox"), "inbox");
  for (const view of ["clients", "profile", "automations", "appointments", "staff", "services", "products", "reports", "settings"] as const) {
    assert.equal(tabFor(view), "profile");
  }
});

test("the profile screen links to every screen that has no tab, once each", () => {
  const items = PROFILE_GROUPS.flat();
  assert.deepEqual(
    items.map((i) => i.view).sort(),
    ["appointments", "automations", "clients", "products", "reports", "services", "staff"],
  );
  for (const item of items) {
    assert.equal(parseRoute(item.path).view, item.view);
    assert.equal(tabFor(item.view), "profile");
  }
  // Settings has its own button at the top of the profile screen.
  assert.equal(items.some((i) => i.view === "settings"), false);
});

test("pages opened from the profile screen go back to it", () => {
  for (const view of ["clients", "automations", "appointments", "staff", "services", "products", "reports", "settings"] as const) {
    assert.deepEqual(backFor(view, false), { path: "/profile", label: "Profile" });
  }
  // Tab screens have no back link, and neither do detail pages, which have their own.
  for (const view of ["profile", "dashboard", "assistant", "calendar", "inbox"] as const) assert.equal(backFor(view, false), null);
  assert.equal(backFor("clients", true), null);
});

test("the old /more address opens the profile screen", () => {
  assert.equal(parseRoute("/more").view, "profile");
  assert.equal(parseRoute("/profile").view, "profile");
});

test("the route knows when the address is the home address", () => {
  assert.deepEqual(parseRoute("/"), { view: "dashboard", id: null, home: true });
  assert.deepEqual(parseRoute(""), { view: "dashboard", id: null, home: true });
  assert.deepEqual(parseRoute("/dashboard"), { view: "dashboard", id: null, home: false });
  assert.deepEqual(parseRoute("/inbox/7"), { view: "inbox", id: "7", home: false });
  // An unknown address shows the dashboard, but it is not the home address.
  assert.deepEqual(parseRoute("/nope"), { view: "dashboard", id: null, home: false });
});

test("a chat shows the time on the first message and after a gap", () => {
  assert.equal(startsNewMoment(undefined, "2026-03-01 10:00:00"), true);
  assert.equal(startsNewMoment("2026-03-01 10:00:00", "2026-03-01 10:05:00"), false);
  assert.equal(startsNewMoment("2026-03-01 10:00:00", "2026-03-01 10:15:00"), true);
  assert.equal(startsNewMoment("2026-03-01T10:00:00Z", "2026-03-02T09:00:00Z"), true);
});

test("a message with no time never shows one", () => {
  assert.equal(startsNewMoment("2026-03-01 10:00:00", null), false);
  assert.equal(startsNewMoment(null, "not a time"), false);
});

test("the page goes back to its top after the keyboard, but never while someone types", () => {
  assert.equal(shouldResetScroll(0, "BODY"), false);
  assert.equal(shouldResetScroll(120, "BODY"), true);
  assert.equal(shouldResetScroll(120, null), true);
  assert.equal(shouldResetScroll(120, "BUTTON"), true);
  assert.equal(shouldResetScroll(120, "TEXTAREA"), false);
  assert.equal(shouldResetScroll(120, "input"), false);
  assert.equal(shouldResetScroll(120, "SELECT"), false);
  assert.equal(shouldResetScroll(120, "DIV", true), false);
});

test("bold marks in chat text become bold parts, and the stars go away", () => {
  assert.deepEqual(boldParts("Hi **Marcus**, you have **616** visits."), ["Hi ", "Marcus", ", you have ", "616", " visits."]);
  assert.deepEqual(boldParts("No marks here."), ["No marks here."]);
  assert.deepEqual(boldParts("2 ** 3 is 8"), ["2 ** 3 is 8"]);
  assert.deepEqual(boldParts("**All**"), ["", "All", ""]);
  assert.deepEqual(boldParts("**one\ntwo**"), ["**one\ntwo**"]);
});

test("the assistant's box hints at what it can do on each screen", () => {
  assert.equal(tollyHint("calendar", "Tolly"), "Create a new appointment");
  assert.equal(tollyHint("automations", "Tolly"), "What can Tolly automate for you?");
  assert.equal(tollyHint("dashboard", "Tolly"), "Tell Tolly what to do next");
  assert.equal(tollyHint("profile", "Tolly"), "Tell Tolly what to do next");
  assert.equal(tollyHint("assistant", "Tolly"), "Message Tolly");
});

test("the hint uses the assistant's name from Settings", () => {
  assert.equal(tollyHint("automations", "Max"), "What can Max automate for you?");
  assert.equal(tollyHint("inbox", "Max"), "Ask Max to text a client");
  assert.equal(tollyHint("reports", " "), "Ask Tolly for a report");
});

test("every hint is one short line", () => {
  const screens = ["dashboard", "inbox", "assistant", "automations", "calendar", "appointments", "clients", "staff", "services", "products", "reports", "settings", "profile"] as const;
  for (const screen of screens) {
    const hints = tollyHints(screen, "Tolly");
    assert.ok(hints.length >= 3, screen);
    assert.equal(new Set(hints).size, hints.length, screen);
    assert.equal(hints[0], tollyHint(screen, "Tolly"));
    for (const hint of hints) {
      assert.ok(hint.length > 0 && hint.length <= 34, hint);
      assert.ok(!hint.includes("\n"));
    }
  }
});

test("a chat list preview keeps maths and names as they are", () => {
  assert.equal(plainPreview("**a** and **b**"), "a and b");
  assert.equal(plainPreview("2**3 = 8"), "2**3 = 8");
  assert.equal(plainPreview("2**3 and 4**5"), "2**3 and 4**5");
  assert.equal(plainPreview("**a**, **b**"), "a, b");
  assert.equal(plainPreview("I found **one client**: **Anth…"), "I found one client: Anth…");
  assert.equal(tidyChatText("## Fix C#"), "Fix C#");
  assert.equal(tidyChatText("a *b* c and *d*"), "a b c and d");
});

test("the letters of a hint start one after another", () => {
  assert.deepEqual(letterDelays("abc"), [0, 22, 44]);
  assert.deepEqual(letterDelays(""), []);
  const long = letterDelays("x".repeat(60));
  assert.equal(long.length, 60);
  assert.ok(long[59] <= 450);
  for (let i = 1; i < long.length; i++) assert.ok(long[i] >= long[i - 1]);
});

test("chat text loses its markdown marks but keeps bold for the bubble", () => {
  assert.equal(tidyChatText("## Today\n- **Sam** at 9\n* Lee at 10"), "Today\n• **Sam** at 9\n• Lee at 10");
  assert.equal(tidyChatText("Run `book` or see [the page](https://x.test/a)."), "Run book or see the page.");
  assert.equal(tidyChatText("> quoted\n\n---\n\n\nSo *very* good"), "quoted\n\nSo very good");
  assert.equal(tidyChatText("2 * 3 * 4 and 5*6*7 and snake_case_name"), "2 * 3 * 4 and 5*6*7 and snake_case_name");
  assert.equal(tidyChatText("Plain text."), "Plain text.");
});

test("a chat list preview is one plain line", () => {
  assert.equal(plainPreview("I found **one clear lapsed client** from the data: **Anth"), "I found one clear lapsed client from the data: Anth");
  assert.equal(plainPreview("# Report\n\n- **$120** today\n- 3 visits"), "Report • $120 today • 3 visits");
  assert.equal(plainPreview("2 ** 3 is 8"), "2 ** 3 is 8");
  assert.equal(plainPreview(""), "");
});

test("the main chat carries the assistant's name, a new chat says so, and a side chat keeps its title", () => {
  assert.equal(chatHeading("main", true, "Main chat", "Tolly"), "Tolly");
  // The main chat can also open by its number.
  assert.equal(chatHeading("7", true, "Main chat", "Max"), "Max");
  assert.equal(chatHeading("main", true, undefined, " "), "Tolly");
  assert.equal(chatHeading("new", false, undefined, "Tolly"), "New chat");
  assert.equal(chatHeading("9", false, "How much did I make today?", "Tolly"), "How much did I make today?");
  // The title has not loaded yet.
  assert.equal(chatHeading("9", false, undefined, "Tolly"), "Tolly");
  assert.equal(chatHeading("9", false, "  ", "Tolly"), "Tolly");
});

test("a swipe from left to right opens the chat list, a swipe back closes it, and a scroll does neither", () => {
  assert.equal(swipeKind(3, 2, false), "wait");
  assert.equal(swipeKind(20, 4, false), "drag");
  assert.equal(swipeKind(6, 30, false), "no");
  assert.equal(swipeKind(12, 11, false), "no");
  // With the list shut, a swipe to the left does nothing.
  assert.equal(swipeKind(-20, 2, false), "no");
  assert.equal(swipeKind(-20, 2, true), "drag");
  assert.equal(swipeKind(20, 2, true), "no");
});

test("the chat settles on the nearer side, and a quick flick wins", () => {
  assert.equal(swipeEnd(200, 320, 0), true);
  assert.equal(swipeEnd(100, 320, 0), false);
  assert.equal(swipeEnd(40, 320, 0.9), true);
  assert.equal(swipeEnd(300, 320, -0.9), false);
  assert.equal(swipeEnd(10, 0, 2), false);
});

test("the pill behind the chosen tab is one tab wide and moves a whole number of tabs", () => {
  const widths = new Set(PHONE_TABS.map((tab) => tabPill(tab.key).width));
  assert.deepEqual([...widths], ["calc((100% - 1.5rem) / 4)"]);
  assert.deepEqual(PHONE_TABS.map((tab) => tabPill(tab.key).translate), [
    "calc(0 * (100% + 0.25rem))",
    "calc(1 * (100% + 0.25rem))",
    "calc(2 * (100% + 0.25rem))",
    "calc(3 * (100% + 0.25rem))",
  ]);
});

test("every page with a title row gets the blur at the top, and the three with their own top do not", () => {
  for (const view of ["calendar", "assistant", "inbox"] as const) assert.equal(hasPageHead(view), false);
  for (const view of ["dashboard", "automations", "appointments", "clients", "staff", "services", "products", "reports", "settings", "profile"] as const) {
    assert.equal(hasPageHead(view), true);
  }
});

test("on phones the pages with a title row scroll as the page itself, and never on wide screens", () => {
  for (const view of ["dashboard", "automations", "appointments", "clients", "staff", "services", "products", "reports", "settings", "profile"] as const) {
    assert.equal(scrollsWithPage(view, true), true);
    assert.equal(scrollsWithPage(view, false), false);
  }
  for (const view of ["calendar", "assistant", "inbox"] as const) {
    assert.equal(scrollsWithPage(view, true), false);
    assert.equal(scrollsWithPage(view, false), false);
  }
});
