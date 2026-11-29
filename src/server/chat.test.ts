import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { MockLanguageModelV4 } from "ai/test";

process.env.SEED_DEMO_DATA = "false";
delete process.env.STAFF_PASSWORD;
delete process.env.STRIPE_SECRET_KEY;

const db = await import("./db.js");
const { default: app } = await import("./index.js");
const { setShopClock } = await import("./shoptime.js");
const agent = await import("./agent.js");
const { saveSettings } = await import("./settings.js");

after(async () => {
  await agent.agentIdle();
  agent.setAgentModel();
  await db.closeDB();
});

// Monday 2 March 2026, 10:00 in New York.
const NOW = "2026-03-02T15:00:00Z";
const TUE = "2026-03-03";
const WED = "2026-03-04";
const JAMIE = "+15555550101";

beforeEach(async () => {
  await agent.agentIdle();
  delete process.env.STAFF_PASSWORD;
  setShopClock(() => new Date(NOW));
  await db.resetDB("pglite:memory");
  await db.exec(`
    INSERT INTO staff (name, title, color) VALUES ('Marcus', 'Owner', '#111111'), ('Dre', 'Barber', '#222222');
    INSERT INTO services (name, duration, price, category) VALUES ('Haircut', 30, 35, 'Cuts'), ('Beard Trim', 15, 15, 'Beard');
    INSERT INTO clients (name, email, phone) VALUES ('Jamie Rivera', 'jamie@example.com', '${JAMIE}');
  `);
});

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method, headers: { "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() as any };
}

// ── A mock model that plays a script ───────────────────────────────

type Step = string | { tool: string; input?: object } | Error;

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** Each call to the model plays the next step: a text, a tool call, or an error. */
function script(steps: Step[], delayMs = 0) {
  const queue = [...steps];
  let active = 0;
  const seen = { calls: 0, maxActive: 0, prompts: [] as string[] };
  const model = new MockLanguageModelV4({
    doGenerate: async (options: any) => {
      seen.calls++;
      seen.prompts.push(JSON.stringify(options.prompt));
      active++;
      seen.maxActive = Math.max(seen.maxActive, active);
      try {
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
        const step = queue.shift() ?? "OK.";
        if (step instanceof Error) throw step;
        if (typeof step === "string") {
          return { content: [{ type: "text", text: step }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
        }
        return {
          content: [{ type: "tool-call", toolCallId: `call-${seen.calls}`, toolName: step.tool, input: JSON.stringify(step.input ?? {}) }],
          finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [],
        };
      } finally {
        active--;
      }
    },
  } as any);
  agent.setAgentModel(model as any);
  return seen;
}

/** Send a client message in the web chat and wait for the assistant. */
async function say(message: string, token?: string) {
  const r = await call("POST", "/api/public/chat/messages", { token, message });
  assert.equal(r.status, 200);
  await agent.agentIdle();
  return r.body.token as string;
}
const clientSees = async (token: string) => (await call("GET", `/api/public/chat/${token}`)).body;
const inbox = async () => (await call("GET", "/api/chat/threads")).body;
const staffSees = async (id: number) => (await call("GET", `/api/chat/threads/${id}`)).body;

async function smsThread(phone: string): Promise<number> {
  const rows = await db.query<{ id: number }>(
    "INSERT INTO chat_threads (kind, channel, phone) VALUES ('client', 'sms', ?) RETURNING id", [phone],
  );
  return rows[0].id;
}
async function text(threadId: number, body: string) {
  const { addMessage } = await import("./chatstore.js");
  await addMessage(threadId, "client", body);
  agent.kickAgent(threadId, "http://shop.test");
  await agent.agentIdle();
}
const book = (patch: object = {}) => call("POST", "/api/public/bookings", {
  name: "Jamie Rivera", phone: JAMIE, date: TUE, time: "10:00", service_ids: [1], ...patch,
});

// ── Tests ──────────────────────────────────────────────────────────

test("the assistant answers in the web chat and signs once", async () => {
  const seen = script(["Hi! We are open 9 to 6.\n- Tolly"]);
  const token = await say("When are you open?");
  const chat = await clientSees(token);
  assert.deepEqual(chat.messages.map((m: any) => m.sender), ["client", "agent"]);
  assert.equal(chat.messages[1].body, "Hi! We are open 9 to 6.\n- Tolly");
  // The chat has no "who is answering" state any more.
  assert.equal(chat.mode, undefined);
  assert.equal(seen.calls, 1);
  // The model reads the shop facts and is told not to sign.
  assert.match(seen.prompts[0], /Our Barbershop/);
  assert.match(seen.prompts[0], /Tomorrow: Tuesday 2026-03-03/);
  assert.match(seen.prompts[0], /Do not sign/);
});

test("the signature follows the settings", async () => {
  await saveSettings({ agent_name: "Max" });
  script(["Sure thing."]);
  const token = await say("Hello");
  assert.equal((await clientSees(token)).messages[1].body, "Sure thing.\n- Max");
  assert.equal((await clientSees(token)).agent_name, "Max");

  await saveSettings({ sign_messages: false });
  script(["No problem. - Max"]);
  await say("Thanks", token);
  assert.equal((await clientSees(token)).messages[3].body, "No problem.");
});

test("booking through the chat makes the booking and links the thread to the client", async () => {
  script([
    { tool: "check_availability", input: { date: TUE, service_ids: [1] } },
    { tool: "book_appointment", input: { name: "Sam Lee", phone: "(555) 555-0199", date: TUE, time: "10:00", service_ids: [1] } },
    "You are booked for Tue, Mar 3 at 10:00 AM.",
  ]);
  const token = await say("Book me a haircut tomorrow at 10. Sam Lee, 555 555 0199. Yes, go ahead.");
  const chat = await clientSees(token);
  assert.match(chat.messages.at(-1).body, /You are booked/);

  const apts = await db.query<any>("SELECT a.*, c.name FROM appointments a JOIN clients c ON c.id = a.client_id");
  assert.equal(apts.length, 1);
  assert.equal(apts[0].source, "chat");
  assert.equal(apts[0].scheduled_date, TUE);
  assert.equal(apts[0].start_time, "10:00");
  assert.equal(apts[0].name, "Sam Lee");

  const list = await inbox();
  assert.equal(list.threads.length, 1);
  assert.equal(list.threads[0].display_name, "Sam Lee");
  assert.equal(list.threads[0].client_id, apts[0].client_id);
  assert.equal(list.threads[0].staff_unread, 1);
});

test("the assistant cannot book without a name and a phone number in the web chat", async () => {
  const seen = script([
    { tool: "book_appointment", input: { date: TUE, time: "10:00", service_ids: [1] } },
    "What is your mobile number?",
  ]);
  await say("Book me tomorrow at 10");
  assert.match(seen.prompts[1], /mobile number/);
  assert.equal((await db.query("SELECT id FROM appointments")).length, 0);
});

test("hand over: the chat goes to a barber and the inbox shows it", async () => {
  script([{ tool: "hand_to_barber", input: { reason: "Wants a wedding party booking." } }, "A barber will reply here soon."]);
  const token = await say("Can you do a wedding party of 8?");
  const chat = await clientSees(token);
  assert.equal(chat.messages.at(-1).body, "A barber will reply here soon.\n- Tolly");

  const list = await inbox();
  assert.equal(list.needs_attention, 1);
  assert.equal(list.threads[0].needs_attention, true);
  // Staff see why. The client does not.
  const detail = await staffSees(list.threads[0].id);
  assert.ok(detail.messages.some((m: any) => m.sender === "note" && /wedding party/.test(m.body)));
  assert.ok(!JSON.stringify(chat).includes("wedding party booking"));

  // The assistant still answers what it can. The chat still waits for the barber.
  const seen = script(["We open at 9."]);
  await say("When do you open?", token);
  assert.equal(seen.calls, 1);
  assert.equal((await clientSees(token)).messages.at(-1).body, "We open at 9.\n- Tolly");
  assert.equal((await inbox()).threads[0].needs_attention, true);
});

test("a chat that already waits for a barber gets no second notice", async () => {
  script([{ tool: "hand_to_barber", input: { reason: "Wants a wedding party booking." } }, ""]);
  const token = await say("Can you do a wedding party of 8?");
  const notices = async () => (await clientSees(token)).messages.filter((m: any) => m.sender === "system").length;
  assert.equal(await notices(), 1);
  const seen = script([{ tool: "hand_to_barber", input: { reason: "Still asks about the wedding party." } }, ""]);
  await say("So can you?", token);
  assert.match(seen.prompts[1], /already asked/);
  assert.equal(await notices(), 1);
  assert.equal((await inbox()).needs_attention, 1);
});

test("the barber replies, then asks the assistant to answer", async () => {
  script(["Hi there."]);
  const token = await say("Hi");
  const id = (await inbox()).threads[0].id;

  assert.equal((await call("POST", `/api/chat/threads/${id}/messages`, { body: "Marcus here." })).body.thread.needs_attention, false);
  // The client answers the barber: the assistant leaves it.
  let seen = script([{ tool: "leave_for_barber" }, "I should not speak."]);
  await say("Hey Marcus", token);
  assert.equal(seen.calls, 2);

  // The barber asks: the assistant writes the text. The client never sees the request.
  seen = script(["Yes! Come by at 3."]);
  const asked = await call("POST", `/api/chat/threads/${id}/ask`, { body: "SECRET-ASK tell him 3pm works" });
  assert.equal(asked.status, 200);
  assert.equal(asked.body.agent_name, "Tolly");
  await agent.agentIdle();
  assert.equal(seen.calls, 1);
  const chat = await clientSees(token);
  assert.equal(chat.messages.at(-1).body, "Yes! Come by at 3.\n- Tolly");
  assert.deepEqual(chat.messages.map((m: any) => m.sender), ["client", "agent", "staff", "client", "agent"]);
  assert.ok(!JSON.stringify(chat).includes("SECRET-ASK"));
  // Staff see what was asked, as a note.
  const view = await staffSees(id);
  assert.ok(view.messages.some((m: any) => m.sender === "note" && m.body === "You asked Tolly: SECRET-ASK tell him 3pm works"));
  // The request is in the system prompt, not in the chat the model reads.
  const prompt = JSON.parse(seen.prompts[0]);
  const system = prompt.filter((m: any) => m.role === "system");
  const rest = prompt.filter((m: any) => m.role !== "system");
  assert.ok(JSON.stringify(system).includes("SECRET-ASK"));
  assert.ok(!JSON.stringify(rest).includes("SECRET-ASK"));

  // The chat is with the assistant again.
  seen = script(["See you then."]);
  await say("Great", token);
  assert.equal(seen.calls, 1);
});

test("the barber can ask when the client wrote nothing new", async () => {
  script(["Hi there."]);
  const token = await say("Hi");
  const id = (await inbox()).threads[0].id;
  const seen = script(["We close early on Friday."]);
  await call("POST", `/api/chat/threads/${id}/ask`, { body: "Tell him we close early on Friday" });
  await agent.agentIdle();
  assert.equal(seen.calls, 1);
  const chat = await clientSees(token);
  assert.deepEqual(chat.messages.map((m: any) => m.sender), ["client", "agent", "agent"]);
  assert.equal(chat.messages.at(-1).body, "We close early on Friday.\n- Tolly");
});

test("asking fails: the barber is told, the client is not", async () => {
  script(["Hi there."]);
  const token = await say("Hi");
  const id = (await inbox()).threads[0].id;
  script([new Error("boom")]);
  await call("POST", `/api/chat/threads/${id}/ask`, { body: "Say hello" });
  await agent.agentIdle();
  const view = await staffSees(id);
  assert.equal(view.thread.needs_attention, true);
  assert.deepEqual((await clientSees(token)).messages.map((m: any) => m.sender), ["client", "agent"]);
});

test("asking needs words, a real chat, and an assistant that is on", async () => {
  script(["Hi there."]);
  await say("Hi");
  const id = (await inbox()).threads[0].id;
  assert.equal((await call("POST", `/api/chat/threads/${id}/ask`, { body: "" })).status, 400);
  assert.equal((await call("POST", `/api/chat/threads/99999/ask`, { body: "Hi" })).status, 404);
  process.env.STAFF_PASSWORD = "test-password-for-chat";
  assert.equal((await call("POST", `/api/chat/threads/${id}/ask`, { body: "Hi" })).status, 401);
  delete process.env.STAFF_PASSWORD;
  if (!process.env.AI_GATEWAY_API_KEY && !process.env.ANTHROPIC_API_KEY) {
    agent.setAgentModel();
    const off = await call("POST", `/api/chat/threads/${id}/ask`, { body: "Say hi" });
    if (!agent.agentConfigured()) {
      assert.equal(off.status, 400);
      assert.match(off.body.error, /Tolly is off right now/);
      assert.ok(!(await staffSees(id)).messages.some((m: any) => m.sender === "note"));
    }
    await agent.agentIdle();
  }
});

test("after a barber replies, the assistant still answers common questions", async () => {
  script(["Hi there."]);
  const token = await say("Hi");
  const id = (await inbox()).threads[0].id;
  await call("POST", `/api/chat/threads/${id}/messages`, { body: "Marcus here. Come at 3." });

  const seen = script(["We are open till 6."]);
  await say("When do you close?", token);
  assert.equal(seen.calls, 1);
  assert.equal((await clientSees(token)).messages.at(-1).body, "We are open till 6.\n- Tolly");
  // The model can tell the barber's words from its own.
  assert.match(seen.prompts[0], /\[A barber wrote\] Marcus here/);
  assert.equal((await staffSees(id)).thread.needs_attention, false);
});

test("a barber's reply clears the wait, and the assistant answers the next question", async () => {
  script([new Error("boom")]);
  const token = await say("Are you open on Sunday?");
  const id = (await inbox()).threads[0].id;
  assert.equal((await staffSees(id)).thread.needs_attention, true);
  // While it waits, the assistant still tries the next message.
  let seen = script(["We are closed on Sunday."]);
  await say("Hello?", token);
  assert.equal(seen.calls, 1);
  assert.equal((await staffSees(id)).thread.needs_attention, true);

  const reply = await call("POST", `/api/chat/threads/${id}/messages`, { body: "Marcus here." });
  assert.equal(reply.body.thread.needs_attention, false);
  assert.equal((await inbox()).needs_attention, 0);
  seen = script(["A haircut is $35."]);
  await say("How much is a haircut?", token);
  assert.equal(seen.calls, 1);
  assert.equal((await clientSees(token)).messages.at(-1).body, "A haircut is $35.\n- Tolly");
});

test("when the client answers the barber, the assistant writes nothing", async () => {
  script(["Hi there."]);
  const token = await say("Hi");
  const id = (await inbox()).threads[0].id;

  const reply = await call("POST", `/api/chat/threads/${id}/messages`, { body: "Hey, it's Marcus. Come by at 3." });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.thread.staff_unread, 0);
  const chat = await clientSees(token);
  assert.equal(chat.messages.at(-1).sender, "staff");
  assert.equal(chat.messages.at(-1).body, "Hey, it's Marcus. Come by at 3.");

  const seen = script([{ tool: "leave_for_barber" }, "I should not speak."]);
  await say("Great, see you", token);
  assert.equal(seen.calls, 2);
  assert.equal((await clientSees(token)).messages.at(-1).sender, "client");
  assert.equal((await inbox()).threads[0].staff_unread, 1);
  assert.equal((await call("POST", `/api/chat/threads/${id}/read`)).body.thread.staff_unread, 0);
});

test("a barber who replies during a run stops the assistant's reply", async () => {
  script(["Too late."], 60);
  const r = await call("POST", "/api/public/chat/messages", { message: "Hi" });
  const id = (await inbox()).threads[0].id;
  assert.equal((await clientSees(r.body.token)).typing, true);
  await call("POST", `/api/chat/threads/${id}/messages`, { body: "Marcus here." });
  await agent.agentIdle();
  const chat = await clientSees(r.body.token);
  assert.deepEqual(chat.messages.map((m: any) => m.sender), ["client", "staff"]);
  assert.equal(chat.typing, false);
});

test("a barber who replies during a run stops a hand-over message too", async () => {
  script([{ tool: "hand_to_barber", input: { reason: "Wants a person" } }, "A barber will reply soon."], 60);
  const r = await call("POST", "/api/public/chat/messages", { message: "Can I talk to Marcus?" });
  const id = (await inbox()).threads[0].id;
  await call("POST", `/api/chat/threads/${id}/messages`, { body: "Marcus here." });
  await agent.agentIdle();
  const chat = await clientSees(r.body.token);
  assert.deepEqual(chat.messages.map((m: any) => m.sender), ["client", "staff"]);
});

test("a barber who asks during a run gets the asked message, not the old reply", async () => {
  const seen = script(["Old reply.", "Your soft guard is ready."], 60);
  const r = await call("POST", "/api/public/chat/messages", { message: "Hi" });
  const id = (await inbox()).threads[0].id;
  assert.equal((await call("POST", `/api/chat/threads/${id}/ask`, { body: "Say the soft guard is ready." })).status, 200);
  await agent.agentIdle();
  assert.equal(seen.calls, 2);
  const chat = await clientSees(r.body.token);
  assert.deepEqual(chat.messages.map((m: any) => m.body), ["Hi", "Your soft guard is ready.\n- Tolly"]);
});

test("two requests before the assistant is free are both passed on", async () => {
  const seen = script(["Old reply.", "Guard is ready, and bring cash."], 60);
  const r = await call("POST", "/api/public/chat/messages", { message: "Hi" });
  const id = (await inbox()).threads[0].id;
  await call("POST", `/api/chat/threads/${id}/ask`, { body: "FIRST-ASK guard is ready." });
  await call("POST", `/api/chat/threads/${id}/ask`, { body: "SECOND-ASK bring cash." });
  await agent.agentIdle();
  assert.match(seen.prompts.at(-1)!, /FIRST-ASK/);
  assert.match(seen.prompts.at(-1)!, /SECOND-ASK/);
  assert.equal((await clientSees(r.body.token)).messages.filter((m: any) => m.sender === "agent").length, 1);
});

test("the assistant cannot stay silent when no barber wrote", async () => {
  const seen = script([{ tool: "leave_for_barber" }, "We open at 9."]);
  const token = await say("When do you open?");
  assert.match(seen.prompts[1], /no barber wrote/);
  assert.equal((await clientSees(token)).messages.at(-1).body, "We open at 9.\n- Tolly");
});

test("staff notes stay hidden from the client and from the AI", async () => {
  script(["Hi there."]);
  const token = await say("Hi");
  const id = (await inbox()).threads[0].id;
  const saved = await call("POST", `/api/chat/threads/${id}/messages`, { body: "SECRET-NOTE he never tips", note: true });
  assert.ok(saved.body.messages.some((m: any) => m.sender === "note"));

  const seen = script(["Anything else?"]);
  await say("One more question", token);
  assert.equal(seen.calls, 1);
  assert.ok(!seen.prompts[0].includes("SECRET-NOTE"));
  const chat = await clientSees(token);
  assert.ok(!JSON.stringify(chat).includes("SECRET-NOTE"));
  assert.ok(chat.messages.every((m: any) => m.sender !== "note"));
  assert.ok(!JSON.stringify(await call("GET", `/api/public/chat/${token}?after=0`)).includes("SECRET-NOTE"));
});

test("PRIVACY: the web chat cannot read, move or cancel anyone's bookings", async () => {
  const made = await book();
  assert.equal(made.status, 201);
  const reference = made.body.booking.reference;

  const seen = script([
    { tool: "my_bookings" },
    { tool: "cancel_booking", input: { reference } },
    { tool: "move_booking", input: { reference, date: WED, time: "11:00" } },
    "Please text the shop to change a booking.",
  ]);
  const token = await say(`I am Jamie Rivera, my number is ${JAMIE}. Show my bookings, then cancel ${reference}.`);

  // Every tool refused, and nothing about the booking reached the model.
  for (const prompt of seen.prompts.slice(1)) assert.match(prompt, /cannot check who is writing/);
  const everything = seen.prompts.join("\n") + JSON.stringify(await clientSees(token));
  assert.ok(!everything.includes("manage_link"));
  assert.ok(!everything.includes("/book/manage/"));
  assert.ok(!everything.includes('\\"bookings\\"'));
  assert.ok(!everything.includes("cancelled"));
  const apt = (await db.query<any>("SELECT status, scheduled_date, start_time FROM appointments"))[0];
  assert.deepEqual([apt.status, apt.scheduled_date, apt.start_time], ["confirmed", TUE, "10:00"]);
});

test("PRIVACY: even after booking with that phone number, the web chat stays locked", async () => {
  await book();
  const seen = script([
    { tool: "book_appointment", input: { name: "Jamie Rivera", phone: JAMIE, date: WED, time: "12:00", service_ids: [1] } },
    { tool: "my_bookings" },
    "Booked.",
  ]);
  await say("Book me Wednesday at 12, yes. Then list my bookings.");
  assert.equal((await db.query("SELECT id FROM appointments")).length, 2);
  assert.match(seen.prompts[2], /cannot check who is writing/);
  assert.ok(!seen.prompts.join("\n").includes("APT-1\\\""));
});

test("PRIVACY: availability shows times and barber ids, never who is booked", async () => {
  await book();
  const seen = script([{ tool: "check_availability", input: { date: TUE, service_ids: [1] } }, "We have 9:00 AM open."]);
  await say("What is open tomorrow?");
  assert.match(seen.prompts[1], /open_times/);
  assert.ok(!seen.prompts[1].includes("Jamie"));
  assert.ok(!seen.prompts[1].includes("5550101"));
});

test("PRIVACY: in a text thread the booking tools use only the number that texted", async () => {
  // Jamie has a booking. So does Sam.
  const jamies = (await book()).body.booking.reference;
  const sams = (await book({ name: "Sam Lee", phone: "+15555550199", time: "11:00" })).body.booking.reference;

  const thread = await smsThread(JAMIE);
  let seen = script([{ tool: "my_bookings" }, { tool: "cancel_booking", input: { reference: sams } }, "Here you go."]);
  await text(thread, "What do I have coming up?");
  assert.ok(seen.prompts[1].includes(jamies));
  assert.ok(!seen.prompts[1].includes(sams));
  assert.ok(!seen.prompts.join("\n").includes("Sam Lee"));
  // Sam's booking cannot be cancelled from Jamie's phone.
  assert.match(seen.prompts[2], /no coming booking with that reference/);
  assert.equal((await db.query<any>("SELECT status FROM appointments WHERE identifier = ?", [sams]))[0].status, "confirmed");

  // Booking by text: the model's phone number is ignored, the name comes from the client record.
  seen = script([
    { tool: "book_appointment", input: { phone: "+15555550199", date: WED, time: "09:00", service_ids: [2] } },
    "Booked.",
  ]);
  await text(thread, "Book a beard trim Wednesday at 9. Yes.");
  const made = (await db.query<any>(
    "SELECT a.source, c.phone, c.name FROM appointments a JOIN clients c ON c.id = a.client_id WHERE a.scheduled_date = ?", [WED],
  ))[0];
  assert.deepEqual([made.source, made.phone, made.name], ["sms", JAMIE, "Jamie Rivera"]);
  assert.match(seen.prompts[0], /Never ask for it/);

  // Jamie can move and cancel their own.
  script([{ tool: "move_booking", input: { reference: jamies, date: TUE, time: "14:00" } }, { tool: "cancel_booking", input: { reference: jamies } }, "Done."]);
  await text(thread, "Move it to 2pm. Actually cancel it. Yes.");
  const mine = (await db.query<any>("SELECT status, start_time FROM appointments WHERE identifier = ?", [jamies]))[0];
  assert.deepEqual([mine.status, mine.start_time], ["cancelled", "14:00"]);
});

test("no AI key: the chat goes to a barber and the client is told", async () => {
  agent.setAgentModel(null);
  const token = await say("Hi, anyone there?");
  const chat = await clientSees(token);
  assert.deepEqual(chat.messages.map((m: any) => [m.sender, m.body]).at(-1), ["system", "A barber will reply soon."]);
  assert.equal((await inbox()).needs_attention, 1);
  // Only one notice, however many messages follow.
  await say("Hello?", token);
  assert.equal((await clientSees(token)).messages.filter((m: any) => m.sender === "system").length, 1);
});

test("the model fails: the chat goes to a barber", async () => {
  script([new Error("boom")]);
  const token = await say("Hi");
  const chat = await clientSees(token);
  assert.equal(chat.messages.at(-1).sender, "system");
  assert.equal((await inbox()).threads[0].needs_attention, true);
});

test("only one assistant run per thread at a time", async () => {
  const seen = script(["First answer.", "Second answer."], 40);
  const first = await call("POST", "/api/public/chat/messages", { message: "One" });
  const token = first.body.token;
  await call("POST", "/api/public/chat/messages", { token, message: "Two" });
  await call("POST", "/api/public/chat/messages", { token, message: "Three" });
  await agent.agentIdle();
  assert.equal(seen.maxActive, 1);
  assert.equal(seen.calls, 2);
  const senders = (await clientSees(token)).messages.map((m: any) => m.sender);
  assert.equal(senders.filter((s: string) => s === "agent").length, 2);
  assert.equal(senders.at(-1), "agent");
});

test("web chat tokens: unknown tokens open nothing", async () => {
  script(["Hi."]);
  const token = await say("Hi");
  assert.equal((await call("GET", "/api/public/chat/not-a-real-token-0000000000")).status, 404);
  assert.equal((await call("GET", "/api/public/chat/x")).status, 404);
  // A wrong token starts a fresh chat. It does not join another one.
  const other = await say("Hello", "wrong-token-000000000000000");
  assert.notEqual(other, token);
  assert.equal((await clientSees(other)).messages.length, 2);
  assert.equal((await call("POST", "/api/public/chat/messages", { message: "  " })).status, 400);
  assert.equal((await call("POST", "/api/public/chat/messages", { message: "x".repeat(2001) })).status, 400);
});

test("the barber's assistant chat is private and unsigned", async () => {
  const seen = script([{ tool: "get_schedule", input: { date: TUE } }, "Tomorrow you have Jamie at 10:00."]);
  await book();
  const sent = await call("POST", "/api/assistant/messages", { body: "What do I have tomorrow?" });
  assert.equal(sent.status, 200);
  await agent.agentIdle();
  const chat = (await call("GET", "/api/assistant")).body;
  assert.deepEqual(chat.messages.map((m: any) => m.sender), ["staff", "agent"]);
  assert.equal(chat.messages[1].body, "Tomorrow you have Jamie at 10:00.");
  assert.equal(chat.thinking, false);
  // Staff tools see the whole schedule.
  assert.match(seen.prompts[1], /Jamie Rivera/);
  // The answer carries a card made from the tool result, not from the words.
  assert.deepEqual(chat.messages[0].widgets, []);
  assert.equal(chat.messages[1].widgets.length, 1);
  const day = chat.messages[1].widgets[0];
  assert.equal(day.kind, "day");
  assert.equal(day.date, TUE);
  assert.equal(day.bookings.length, 1);
  assert.equal(day.bookings[0].client, "Jamie Rivera");
  assert.match(day.bookings[0].time, /^10:00-\d\d:\d\d$/);
  // It is not in the inbox, and no client route reaches it.
  assert.equal((await inbox()).threads.length, 0);
  assert.equal((await call("GET", "/api/chat/threads/1")).status, 404);

  agent.setAgentModel(null);
  await call("POST", "/api/assistant/messages", { body: "Hello?" });
  await agent.agentIdle();
  const off = (await call("GET", "/api/assistant")).body;
  assert.equal(off.configured, false);
  assert.match(off.messages.at(-1).body, /no AI key/);
});

test("the main chat is always the same chat, and the side chats stay apart", async () => {
  // It is there before the first message, with no messages.
  const empty = (await call("GET", "/api/assistant")).body;
  assert.equal(empty.title, "Main chat");
  assert.deepEqual(empty.messages, []);
  // A chat with no message is not in the list. The screen shows the main chat on its own.
  let list = (await call("GET", "/api/assistant/threads")).body;
  assert.deepEqual(list.threads, []);

  script(["Main answer."]);
  const sent = await call("POST", "/api/assistant/messages", { body: "A main question" });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.id, empty.id);
  assert.equal(sent.body.title, "Main chat");
  assert.equal(sent.body.thinking, true);
  await agent.agentIdle();

  // The answer waits with a dot until the main chat is opened.
  list = (await call("GET", "/api/assistant/threads")).body;
  assert.deepEqual(list.threads.map((t: any) => [t.id, t.title, t.main]), [[empty.id, "Main chat", true]]);
  assert.equal(list.threads[0].unread, true);
  assert.equal(list.threads[0].preview, "Main answer.");
  assert.deepEqual((await call("GET", "/api/assistant")).body.messages.map((m: any) => m.body), ["A main question", "Main answer."]);
  assert.equal((await call("GET", "/api/assistant/threads")).body.threads[0].unread, false);

  // A side chat is a different chat. It is never the main one.
  script(["Side answer."]);
  const side = await call("POST", "/api/assistant/threads", { body: "A side question" });
  await agent.agentIdle();
  assert.notEqual(side.body.id, empty.id);
  list = (await call("GET", "/api/assistant/threads")).body;
  assert.deepEqual(list.threads.filter((t: any) => t.main).map((t: any) => t.id), [empty.id]);
  assert.equal(list.threads.find((t: any) => t.id === side.body.id).main, false);

  // The main chat keeps going in the same place, and does not read the side chat.
  const seen = script(["Still here."]);
  const again = await call("POST", "/api/assistant/messages", { body: "And again" });
  await agent.agentIdle();
  assert.equal(again.body.id, empty.id);
  assert.match(seen.prompts[0], /Main answer\./);
  assert.doesNotMatch(seen.prompts[0], /Side answer\./);
  assert.equal((await call("GET", "/api/assistant")).body.messages.length, 4);
  // The main chat also opens by its number.
  assert.equal((await call("GET", `/api/assistant/threads/${empty.id}`)).body.title, "Main chat");
  assert.equal((await call("POST", "/api/assistant/messages", { body: "  " })).status, 400);
});

test("the first chat from before becomes the main chat, and a long chat shows its newest part", async () => {
  const store = await import("./chatstore.js");
  const old = await store.createAssistantThread("Assistant");
  const other = await store.createAssistantThread("Another topic");
  await store.addMessage(other.id, "staff", "Something else");
  for (let i = 1; i <= 205; i += 1) await store.addMessage(old.id, "staff", `Line ${i}`);

  const main = (await call("GET", "/api/assistant")).body;
  assert.equal(main.id, old.id);
  assert.equal(main.title, "Main chat");
  assert.equal(main.messages.length, 200);
  assert.equal(main.messages[0].body, "Line 6");
  assert.equal(main.messages.at(-1).body, "Line 205");
  // Asking again makes no second main chat.
  await Promise.all([store.assistantThread(), store.assistantThread()]);
  const list = (await call("GET", "/api/assistant/threads")).body;
  assert.equal(list.threads.length, 2);
  assert.deepEqual(list.threads.filter((t: any) => t.main).map((t: any) => t.id), [old.id]);
});

test("each question to the assistant starts a chat of its own", async () => {
  // The main chat is kept and listed.
  script(["Old answer."]);
  await call("POST", "/api/assistant/messages", { body: "An old question" });
  await agent.agentIdle();

  script(["You made $120 today."], 200);
  const made = await call("POST", "/api/assistant/threads", { body: "  How much did I\nmake today?  " });
  assert.equal(made.status, 200);
  assert.equal(made.body.title, "How much did I make today?");
  assert.deepEqual(made.body.messages.map((m: any) => m.sender), ["staff"]);
  assert.equal(made.body.thinking, true);

  // While the assistant works, the row shows the typing dots and no dot badge.
  let list = (await call("GET", "/api/assistant/threads")).body;
  assert.deepEqual(list.threads.map((t: any) => t.title), ["How much did I make today?", "Main chat"]);
  assert.equal(list.threads[0].id, made.body.id);
  assert.equal(list.threads[0].thinking, true);
  assert.equal(list.threads[0].unread, false);
  assert.equal(list.threads[1].thinking, false);

  await agent.agentIdle();
  // The answer is in: the dots go, the dot badge shows.
  list = (await call("GET", "/api/assistant/threads")).body;
  assert.equal(list.threads[0].thinking, false);
  assert.equal(list.threads[0].unread, true);
  assert.equal(list.threads[0].preview, "You made $120 today.");

  // Opening the chat clears the dot. Each chat has only its own messages.
  const open = (await call("GET", `/api/assistant/threads/${made.body.id}`)).body;
  assert.deepEqual(open.messages.map((m: any) => m.body), ["How much did I\nmake today?", "You made $120 today."]);
  assert.equal((await call("GET", "/api/assistant/threads")).body.threads[0].unread, false);
  const old = (await call("GET", `/api/assistant/threads/${list.threads[1].id}`)).body;
  assert.deepEqual(old.messages.map((m: any) => m.body), ["An old question", "Old answer."]);

  // A second question in the same chat stays in it, and the assistant reads the chat so far.
  const seen = script(["More than yesterday."]);
  const more = await call("POST", `/api/assistant/threads/${made.body.id}/messages`, { body: "Is that good?" });
  assert.equal(more.status, 200);
  await agent.agentIdle();
  assert.match(seen.prompts[0], /You made \$120 today\./);
  assert.doesNotMatch(seen.prompts[0], /An old question/);
  assert.equal((await call("GET", `/api/assistant/threads/${made.body.id}`)).body.messages.length, 4);
  assert.equal((await call("GET", "/api/assistant/threads")).body.threads.length, 2);

  // A long first message makes a short title.
  script(["Ok."]);
  const long = await call("POST", "/api/assistant/threads", { body: "x".repeat(300) });
  await agent.agentIdle();
  assert.equal(long.body.title.length, 80);

  assert.equal((await call("POST", "/api/assistant/threads", { body: "  " })).status, 400);
  assert.equal((await call("GET", "/api/assistant/threads/999")).status, 404);
  assert.equal((await call("POST", "/api/assistant/threads/999/messages", { body: "Hi" })).status, 404);
});

test("the assistant's chats never open a client chat, and the inbox never shows them", async () => {
  script(["Hi!"]);
  await say("Hello");
  const clientChat = (await inbox()).threads[0].id;
  assert.equal((await call("GET", `/api/assistant/threads/${clientChat}`)).status, 404);
  assert.equal((await call("POST", `/api/assistant/threads/${clientChat}/messages`, { body: "Hi" })).status, 404);
  script(["Sure."]);
  const mine = await call("POST", "/api/assistant/threads", { body: "A private question" });
  await agent.agentIdle();
  assert.equal((await inbox()).threads.length, 1);
  assert.equal((await call("GET", `/api/chat/threads/${mine.body.id}`)).status, 404);
  assert.deepEqual((await call("GET", "/api/assistant/threads")).body.threads.map((t: any) => t.title), ["A private question"]);
  // Reading a client chat still does not count an answer to the client as unread.
  assert.equal((await inbox()).threads[0].staff_unread, 1);
});

test("cards are only for the barber's assistant chat, never for a client chat", async () => {
  script([{ tool: "check_availability", input: { date: TUE, service_ids: [1] } }, "We have 9:00 AM open."]);
  const token = await say("What is open on Tuesday?");
  const id = (await inbox()).threads[0].id;
  // Nothing is saved for the client chat, and no view of it has cards.
  assert.deepEqual((await db.query<{ widgets: string | null }>("SELECT widgets FROM chat_messages WHERE widgets IS NOT NULL")), []);
  for (const m of (await clientSees(token)).messages) assert.equal("widgets" in m, false);
  for (const m of (await staffSees(id)).messages) assert.equal("widgets" in m, false);

  // The same question from the barber gives a card of open times.
  script([{ tool: "check_availability", input: { date: TUE, service_ids: [1] } }, ""]);
  await call("POST", "/api/assistant/messages", { body: "What is open on Tuesday?" });
  await agent.agentIdle();
  const answer = (await call("GET", "/api/assistant")).body.messages.at(-1);
  assert.equal(answer.sender, "agent");
  // The assistant had no words, so the card speaks for it.
  assert.equal(answer.body, "Here you go.");
  assert.equal(answer.widgets[0].kind, "open_times");
  assert.equal(answer.widgets[0].date, TUE);
  assert.ok(answer.widgets[0].times.includes("09:00"));
  // The client still sees no cards.
  for (const m of (await clientSees(token)).messages) assert.equal("widgets" in m, false);
});

test("the inbox and the assistant need a staff login; the web chat does not", async () => {
  script(["Hi."]);
  process.env.STAFF_PASSWORD = "test-password-for-chat";
  assert.equal((await call("GET", "/api/chat/threads")).status, 401);
  assert.equal((await call("GET", "/api/assistant")).status, 401);
  assert.equal((await call("POST", "/api/assistant/messages", { body: "Hi" })).status, 401);
  assert.equal((await call("GET", "/api/assistant/threads")).status, 401);
  assert.equal((await call("POST", "/api/assistant/threads", { body: "Hi" })).status, 401);
  assert.equal((await call("GET", "/api/assistant/threads/1")).status, 401);
  assert.equal((await call("POST", "/api/assistant/threads/1/messages", { body: "Hi" })).status, 401);
  assert.equal((await call("POST", "/api/chat/threads/1/messages", { body: "Hi" })).status, 401);
  const r = await call("POST", "/api/public/chat/messages", { message: "Hi" });
  assert.equal(r.status, 200);
  await agent.agentIdle();
});

test("a barber who replies during a run stops booking changes", async () => {
  script([{ tool: "book_appointment", input: { name: "Jamie Rivera", phone: JAMIE, date: TUE, time: "10:00", service_ids: [1] } }, "Booked."], 60);
  const r = await call("POST", "/api/public/chat/messages", { message: "Book me Tuesday at 10. Yes." });
  const id = (await inbox()).threads[0].id;
  await call("POST", `/api/chat/threads/${id}/messages`, { body: "Marcus here." });
  await agent.agentIdle();
  assert.equal((await db.query("SELECT id FROM appointments")).length, 0);
  assert.deepEqual((await clientSees(r.body.token)).messages.map((m: any) => m.sender), ["client", "staff"]);
});

test("the model fails after booking: the client still hears what was booked", async () => {
  script([{ tool: "book_appointment", input: { name: "Jamie Rivera", phone: JAMIE, date: TUE, time: "10:00", service_ids: [1] } }, new Error("boom")]);
  const token = await say("Book me Tuesday at 10. Yes.");
  assert.equal((await db.query("SELECT id FROM appointments")).length, 1);
  const chat = await clientSees(token);
  const receipt = chat.messages.find((m: any) => m.sender === "agent");
  assert.match(receipt.body, /Your visit is booked: Tuesday 2026-03-03 at 10:00 \(APT-\d+\)/);
  assert.match(receipt.body, /\/book\/manage\//);
});

test("ask after a failed run: the assistant answers the waiting client", async () => {
  script([new Error("boom")]);
  const token = await say("Are you open on Sunday?");
  const id = (await inbox()).threads[0].id;
  assert.equal((await clientSees(token)).messages.at(-1).sender, "system");

  const seen = script(["We are closed on Sunday."]);
  await call("POST", `/api/chat/threads/${id}/ask`, { body: "Answer his question" });
  await agent.agentIdle();
  assert.equal(seen.calls, 1);
  assert.equal((await clientSees(token)).messages.at(-1).body, "We are closed on Sunday.\n- Tolly");
});

test("the assistant speaks to the barber directly when the shop has one barber", async () => {
  const settings = await (await import("./settings.js")).getSettings();
  // Two active barbers: we do not know who reads the chat, so no name is given.
  assert.equal(await agent.soleBarber(), null);
  assert.ok(!agent.staffPrompt(settings, false, await agent.soleBarber()).includes("You are talking with"));

  await db.run("UPDATE staff SET active = 0 WHERE name = 'Dre'");
  try {
    assert.equal(await agent.soleBarber(), "Marcus");
    const seen = script(["You have nothing tomorrow."]);
    await call("POST", "/api/assistant/messages", { body: "What do I have tomorrow?" });
    await agent.agentIdle();
    const system = JSON.stringify(JSON.parse(seen.prompts[0]).filter((m: any) => m.role === "system"));
    assert.ok(system.includes("You are talking with Marcus"));
    assert.ok(system.includes("Texts to clients still name the barber."));
    // With no name, the assistant prompt names nobody.
    assert.ok(!agent.staffPrompt(settings).includes("Marcus"));
    // A client chat never gets this line.
    const client = script(["Hi!"]);
    await say("Hello");
    assert.ok(!client.prompts[0].includes("You are talking with"));
  } finally {
    await db.run("UPDATE staff SET active = 1 WHERE name = 'Dre'");
  }
});
