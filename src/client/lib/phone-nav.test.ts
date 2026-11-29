import assert from "node:assert/strict";
import { test } from "node:test";
import { backFor, boldParts, letterDelays, PHONE_TABS, plainPreview, PROFILE_GROUPS, screenFor, shouldResetScroll, dialOrder, dialStep, dialTurn, startsNewMoment, swipeEnd, swipeKind, tabFor, tabPill, tidyChatText, tollyHint, tollyHints } from "./phone-nav.ts";
import { parseRoute } from "../hooks/use-router.ts";

test("the tabs are the assistant, the calendar, the inbox and the profile", () => {
  assert.deepEqual(PHONE_TABS.map((t) => t.key), ["agent", "calendar", "inbox", "profile"]);
  assert.equal(PHONE_TABS[3].path, "/profile");
  assert.equal(PHONE_TABS[0].path, "/assistant");
  assert.equal(PHONE_TABS[1].path, "/calendar");
});

test("a phone opens on the assistant, a wide screen on the dashboard", () => {
  assert.equal(screenFor("dashboard", true, true), "assistant");
  assert.equal(screenFor("dashboard", true, false), "dashboard");
});

test("a phone can still open the dashboard at /dashboard", () => {
  assert.equal(screenFor("dashboard", false, true), "dashboard");
});

test("other screens are the same on every size", () => {
  for (const isPhone of [true, false]) {
    assert.equal(screenFor("calendar", false, isPhone), "calendar");
    assert.equal(screenFor("inbox", false, isPhone), "inbox");
    assert.equal(screenFor("assistant", false, isPhone), "assistant");
  }
});

test("each screen lights up the right tab", () => {
  assert.equal(tabFor("assistant"), "agent");
  assert.equal(tabFor("calendar"), "calendar");
  assert.equal(tabFor("inbox"), "inbox");
  for (const view of ["clients", "dashboard", "profile", "automations", "appointments", "staff", "services", "products", "reports", "settings"] as const) {
    assert.equal(tabFor(view), "profile");
  }
});

test("the profile screen links to every screen that has no tab, once each", () => {
  const items = PROFILE_GROUPS.flat();
  assert.deepEqual(
    items.map((i) => i.view).sort(),
    ["appointments", "automations", "clients", "dashboard", "products", "reports", "services", "staff"],
  );
  for (const item of items) {
    assert.equal(parseRoute(item.path).view, item.view);
    assert.equal(tabFor(item.view), "profile");
  }
  // Settings has its own button at the top of the profile screen.
  assert.equal(items.some((i) => i.view === "settings"), false);
});

test("pages opened from the profile screen go back to it", () => {
  for (const view of ["clients", "dashboard", "automations", "appointments", "staff", "services", "products", "reports", "settings"] as const) {
    assert.deepEqual(backFor(view, false), { path: "/profile", label: "Profile" });
  }
  // Tab screens have no back link, and neither do detail pages, which have their own.
  for (const view of ["profile", "assistant", "calendar", "inbox"] as const) assert.equal(backFor(view, false), null);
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

test("a sideways swipe moves the chat, and a scroll does not", () => {
  assert.equal(swipeKind(3, 2, false), "wait");
  assert.equal(swipeKind(20, 4, false), "drag");
  assert.equal(swipeKind(6, 30, false), "no");
  assert.equal(swipeKind(12, 11, false), "no");
  assert.equal(swipeKind(-20, 2, false), "drag");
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

test("the dial starts with a new chat, then the main chat, then the side chats", () => {
  assert.deepEqual(dialOrder([9, 4], "main"), ["new", "main", "9", "4"]);
  assert.deepEqual(dialOrder([], "new"), ["new", "main"]);
  // A chat made a moment ago is not in the list yet. It sits next to the main chat.
  assert.deepEqual(dialOrder([9, 4], "12"), ["new", "main", "12", "9", "4"]);
});

test("one step on the dial goes to the next chat, and stops at the ends", () => {
  const order = dialOrder([9, 4], "main");
  assert.equal(dialStep(order, "main", -1), "new");
  assert.equal(dialStep(order, "main", 1), "9");
  assert.equal(dialStep(order, "9", 1), "4");
  assert.equal(dialStep(order, "4", 1), null);
  assert.equal(dialStep(order, "new", -1), null);
  assert.equal(dialStep(order, "77", 1), null);
});

test("a swipe to the right turns the dial to the left, and a small move does not turn it", () => {
  assert.equal(dialTurn(200, 375, 0.1), -1);
  assert.equal(dialTurn(-200, 375, -0.1), 1);
  assert.equal(dialTurn(40, 375, 0.9), -1);
  assert.equal(dialTurn(-40, 375, -0.9), 1);
  assert.equal(dialTurn(60, 375, 0.1), 0);
  assert.equal(dialTurn(-60, 375, -0.1), 0);
  assert.equal(dialTurn(300, 0, 2), 0);
});

test("a tap that slips a little is fast, but it does not turn the dial", () => {
  // 12 px in 24 ms is quicker than a real flick. It is still a tap.
  assert.equal(dialTurn(12, 375, 0.5), 0);
  assert.equal(dialTurn(-12, 375, -0.5), 0);
  assert.equal(dialTurn(29, 375, 2), 0);
  assert.equal(dialTurn(30, 375, 0.5), -1);
  assert.equal(dialTurn(-30, 375, -0.5), 1);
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
