import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import { query } from "./db.js";
import { getSettings } from "./settings.js";
import { publicBaseUrl } from "./public.js";
import { agentConfigured, isAgentRunning, kickAgent } from "./agent.js";
import { clientIp } from "./auth.js";
import { chatLimit } from "./ratelimit.js";
import { parseWidgets } from "./widgets.js";
import {
  addMessage, allMessages, assistantThread, latestMessages, assistantThreadById, createAssistantThread, createWebThread, getThread, markRead, MAX_MESSAGE,
  messagesForClient, setMode, threadByToken, type Message, type Thread,
} from "./chatstore.js";

/**
 * Chat routes.
 *
 * Public (the widget on the booking page): send a message, read the thread.
 * The browser keeps a secret token for its thread. Clients never get notes.
 *
 * Staff (the dashboard): the inbox, and the barber's private chat with the assistant.
 */

const ErrorSchema = z.object({ error: z.string() });
const json = <T extends z.ZodTypeAny>(schema: T) => ({ content: { "application/json": { schema } } });
const errors = {
  400: { description: "Bad request", ...json(ErrorSchema) },
  404: { description: "Not found", ...json(ErrorSchema) },
};

const MessageSchema = z.object({
  id: z.number(), sender: z.string(), body: z.string(), delivery_status: z.string(), created_at: z.string(),
}).openapi("ChatMessage");

const view = (m: Message) => ({ id: m.id, sender: m.sender, body: m.body, delivery_status: m.delivery_status, created_at: m.created_at });
/** What a client gets: no delivery details. */
const clientView = (m: Message) => ({ id: m.id, sender: m.sender, body: m.body, created_at: m.created_at });

const Body = z.string().trim().min(1, "Write a message.").max(MAX_MESSAGE, "That message is too long.");
const IdParam = z.object({ id: z.coerce.number().int().positive() });

// ── Public ─────────────────────────────────────────────────────────

const ClientMessageSchema = MessageSchema.omit({ delivery_status: true }).openapi("PublicChatMessage");
const PublicThreadSchema = z.object({
  token: z.string(),
  agent_name: z.string(),
  /** "agent" while the assistant answers, "human" when a barber has the chat. */
  mode: z.string(),
  typing: z.boolean(),
  messages: z.array(ClientMessageSchema),
}).openapi("PublicChat");

const publicSendRoute = createRoute({
  method: "post", path: "/api/public/chat/messages", tags: ["Public chat"],
  summary: "Send a message in the web chat. Without a token, a new chat starts.",
  request: { body: json(z.object({ token: z.string().max(64).optional(), message: Body })) },
  responses: {
    200: { description: "The chat", ...json(PublicThreadSchema) }, 400: errors[400],
    429: { description: "Too many messages", ...json(ErrorSchema) },
  },
});

const publicReadRoute = createRoute({
  method: "get", path: "/api/public/chat/{token}", tags: ["Public chat"],
  summary: "Read the web chat.",
  request: { params: z.object({ token: z.string() }), query: z.object({ after: z.coerce.number().int().min(0).optional() }) },
  responses: { 200: { description: "The chat", ...json(PublicThreadSchema) }, 404: errors[404] },
});

async function publicThread(thread: Thread, after = 0) {
  const settings = await getSettings();
  return {
    token: thread.token!,
    agent_name: settings.agent_name,
    mode: thread.mode,
    typing: isAgentRunning(thread.id),
    messages: (await messagesForClient(thread.id, after)).map(clientView),
  };
}

// ── Staff ──────────────────────────────────────────────────────────

const ThreadSchema = z.object({
  id: z.number(), channel: z.string(), display_name: z.string(), phone: z.string().nullable(), client_id: z.number().nullable(),
  mode: z.string(), needs_attention: z.boolean(), staff_unread: z.number(), last_message_at: z.string().nullable(),
  preview: z.string(),
}).openapi("ChatThread");

const ThreadDetailSchema = z.object({ thread: ThreadSchema, agent_name: z.string(), typing: z.boolean(), messages: z.array(MessageSchema) }).openapi("ChatThreadDetail");

type ThreadRow = Thread & { preview: string | null };

const threadView = (t: ThreadRow) => ({
  id: t.id, channel: t.channel, display_name: t.display_name || (t.phone ?? "") || `Web chat #${t.id}`, phone: t.phone, client_id: t.client_id,
  mode: t.mode, needs_attention: t.needs_attention === 1, staff_unread: t.staff_unread, last_message_at: t.last_message_at,
  preview: (t.preview ?? "").slice(0, 140),
});

const PREVIEW = "(SELECT m.body FROM chat_messages m WHERE m.thread_id = t.id AND m.sender != 'note' ORDER BY m.id DESC LIMIT 1) AS preview";

async function clientThreadRow(id: number): Promise<ThreadRow | null> {
  const rows = await query<ThreadRow>(`SELECT t.*, ${PREVIEW} FROM chat_threads t WHERE t.id = ? AND t.kind = 'client'`, [id]);
  return rows[0] ?? null;
}

async function detail(id: number) {
  const row = await clientThreadRow(id);
  if (!row) return null;
  const { agent_name } = await getSettings();
  return { thread: threadView(row), agent_name, typing: isAgentRunning(id), messages: (await allMessages(id)).map(view) };
}

const listRoute = createRoute({
  method: "get", path: "/api/chat/threads", tags: ["Chat"], summary: "The inbox: chats with clients, newest first.",
  responses: { 200: { description: "Threads", ...json(z.object({ threads: z.array(ThreadSchema), unread: z.number(), needs_attention: z.number() })) } },
});

const threadRoute = createRoute({
  method: "get", path: "/api/chat/threads/{id}", tags: ["Chat"], summary: "One chat, with staff notes.",
  request: { params: IdParam },
  responses: { 200: { description: "Thread", ...json(ThreadDetailSchema) }, 404: errors[404] },
});

const readRoute = createRoute({
  method: "post", path: "/api/chat/threads/{id}/read", tags: ["Chat"], summary: "Mark a chat as read.",
  request: { params: IdParam },
  responses: { 200: { description: "Thread", ...json(ThreadDetailSchema) }, 404: errors[404] },
});

const replyRoute = createRoute({
  method: "post", path: "/api/chat/threads/{id}/messages", tags: ["Chat"],
  summary: "Reply to the client, or save a staff-only note. After a reply, the assistant waits while the barber talks.",
  request: { params: IdParam, body: json(z.object({ body: Body, note: z.boolean().optional() })) },
  responses: { 200: { description: "Thread", ...json(ThreadDetailSchema) }, 400: errors[400], 404: errors[404] },
});

const askRoute = createRoute({
  method: "post", path: "/api/chat/threads/{id}/ask", tags: ["Chat"],
  summary: "Ask the assistant to write to the client. The client never sees the request, only the assistant's message.",
  request: { params: IdParam, body: json(z.object({ body: Body })) },
  responses: { 200: { description: "Thread", ...json(ThreadDetailSchema) }, 400: errors[400], 404: errors[404] },
});

/** Only the staff assistant chat carries cards. Client and inbox views never do. */
const AssistantMessageSchema = MessageSchema.extend({
  widgets: z.array(z.object({ kind: z.string() }).passthrough()).openapi({ description: "Cards to draw under this answer." }),
}).openapi("AssistantMessage");

const AssistantSchema = z.object({
  agent_name: z.string(), configured: z.boolean(), thinking: z.boolean(), messages: z.array(AssistantMessageSchema),
}).openapi("AssistantChat");

// ── The barber's chats with the assistant: many, each about one thing ──

const AssistantThreadSchema = z.object({
  id: z.number(), title: z.string(),
  main: z.boolean().openapi({ description: "The one main chat. The others are side chats." }), preview: z.string(), last_message_at: z.string().nullable(),
  thinking: z.boolean().openapi({ description: "The assistant is writing an answer in this chat." }),
  unread: z.boolean().openapi({ description: "The assistant answered and the barber has not opened the chat yet." }),
}).openapi("AssistantThread");

const AssistantThreadsSchema = z.object({
  agent_name: z.string(), configured: z.boolean(), threads: z.array(AssistantThreadSchema),
}).openapi("AssistantThreads");

const AssistantThreadDetailSchema = AssistantSchema.extend({ id: z.number(), title: z.string() }).openapi("AssistantThreadDetail");

const assistantRoute = createRoute({
  method: "get", path: "/api/assistant", tags: ["Assistant"], summary: "The barber's main chat with the assistant. Opening it marks it as read.",
  responses: { 200: { description: "Chat", ...json(AssistantThreadDetailSchema) } },
});

const assistantSendRoute = createRoute({
  method: "post", path: "/api/assistant/messages", tags: ["Assistant"], summary: "Write in the main chat. The answer arrives a moment later.",
  request: { body: json(z.object({ body: Body })) },
  responses: { 200: { description: "Chat", ...json(AssistantThreadDetailSchema) }, 400: errors[400] },
});

const assistantThreadsRoute = createRoute({
  method: "get", path: "/api/assistant/threads", tags: ["Assistant"], summary: "The barber's chats with the assistant, newest first. The main chat is one of them once it has a message.",
  responses: { 200: { description: "Chats", ...json(AssistantThreadsSchema) } },
});

const assistantNewThreadRoute = createRoute({
  method: "post", path: "/api/assistant/threads", tags: ["Assistant"],
  summary: "Start a new chat with the assistant. The answer arrives a moment later.",
  request: { body: json(z.object({ body: Body })) },
  responses: { 200: { description: "The new chat", ...json(AssistantThreadDetailSchema) }, 400: errors[400] },
});

const assistantThreadRoute = createRoute({
  method: "get", path: "/api/assistant/threads/{id}", tags: ["Assistant"], summary: "One chat with the assistant. Opening it marks it as read.",
  request: { params: IdParam },
  responses: { 200: { description: "Chat", ...json(AssistantThreadDetailSchema) }, 404: errors[404] },
});

const assistantThreadSendRoute = createRoute({
  method: "post", path: "/api/assistant/threads/{id}/messages", tags: ["Assistant"], summary: "Write in one chat with the assistant.",
  request: { params: IdParam, body: json(z.object({ body: Body })) },
  responses: { 200: { description: "Chat", ...json(AssistantThreadDetailSchema) }, 400: errors[400], 404: errors[404] },
});

/** How long a question may wait before the list stops showing the typing dots. */
const THINKING_SECONDS = 120;

/**
 * True while the assistant works on this chat. The run may be in another copy of
 * the server, so a fresh question with no answer yet also counts.
 */
function isThinking(threadId: number, lastSender: string | null | undefined, lastAt: string | null | undefined): boolean {
  if (isAgentRunning(threadId)) return true;
  if (lastSender !== "staff" || !lastAt || !agentConfigured()) return false;
  const age = (Date.now() - Date.parse(`${lastAt.replace(" ", "T")}Z`)) / 1000;
  return age >= 0 && age < THINKING_SECONDS;
}

/** The main chat has one fixed name. A chat called "Assistant" that is not the main chat is from before there were many. */
const threadTitle = (t: Thread) => (t.is_main ? "Main chat" : !t.display_name || t.display_name === "Assistant" ? "Earlier chat" : t.display_name);

async function assistantThreadView(thread: Thread) {
  const settings = await getSettings();
  const messages = await latestMessages(thread.id);
  const last = messages[messages.length - 1];
  return {
    id: thread.id, title: threadTitle(thread),
    agent_name: settings.agent_name, configured: agentConfigured(), thinking: isThinking(thread.id, last?.sender, last?.created_at),
    messages: messages.map((m) => ({ ...view(m), widgets: m.sender === "agent" ? parseWidgets(m.widgets) : [] })),
  };
}

export function registerChatRoutes(app: OpenAPIHono): void {
  // ── Public ──
  app.openapi(publicSendRoute, async (c) => {
    const { token, message } = c.req.valid("json");
    if ((await chatLimit.hit(clientIp(c))) > 0) {
      return c.json({ error: "You are sending messages too fast. Wait a minute, then try again." }, 429);
    }
    // An unknown token starts a new chat. It never opens someone else's.
    const thread = (token ? await threadByToken(token) : null) ?? (await createWebThread());
    await addMessage(thread.id, "client", message);
    kickAgent(thread.id, publicBaseUrl(c.req.url));
    return c.json(await publicThread((await getThread(thread.id))!), 200);
  });

  app.openapi(publicReadRoute, async (c) => {
    const thread = await threadByToken(c.req.valid("param").token);
    if (!thread) return c.json({ error: "We could not find that chat." }, 404);
    return c.json(await publicThread(thread, c.req.valid("query").after ?? 0), 200);
  });

  // ── Staff ──
  app.openapi(listRoute, async (c) => {
    const rows = await query<ThreadRow>(
      `SELECT t.*, ${PREVIEW} FROM chat_threads t WHERE t.kind = 'client' AND t.last_message_at IS NOT NULL
       ORDER BY t.last_message_at DESC, t.id DESC LIMIT 200`,
    );
    const threads = rows.map(threadView);
    return c.json({
      threads,
      unread: threads.filter((t) => t.staff_unread > 0).length,
      needs_attention: threads.filter((t) => t.needs_attention).length,
    }, 200);
  });

  app.openapi(threadRoute, async (c) => {
    const found = await detail(c.req.valid("param").id);
    return found ? c.json(found, 200) : c.json({ error: "Chat not found." }, 404);
  });

  app.openapi(readRoute, async (c) => {
    const { id } = c.req.valid("param");
    if (!(await clientThreadRow(id))) return c.json({ error: "Chat not found." }, 404);
    await markRead(id);
    return c.json((await detail(id))!, 200);
  });

  app.openapi(replyRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { body, note } = c.req.valid("json");
    if (!(await clientThreadRow(id))) return c.json({ error: "Chat not found." }, 404);
    if (note) {
      await addMessage(id, "note", body);
    } else {
      // The barber is writing: the assistant waits. It answers again by itself after the barber has been quiet for a while.
      await setMode(id, "human", false);
      await addMessage(id, "staff", body);
    }
    await markRead(id);
    return c.json((await detail(id))!, 200);
  });

  app.openapi(askRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { body } = c.req.valid("json");
    const row = await clientThreadRow(id);
    if (!row) return c.json({ error: "Chat not found." }, 404);
    const { agent_name } = await getSettings();
    if (row.opted_out === 1) return c.json({ error: `This client stopped texts. ${agent_name} cannot text them.` }, 400);
    if (!agentConfigured()) return c.json({ error: `${agent_name} is off right now. Write the reply yourself.` }, 400);
    // A staff-only note keeps the request. The client gets only what the assistant writes.
    await addMessage(id, "note", `You asked ${agent_name}: ${body}`);
    // The assistant has the chat again, and answers the client from here on.
    await setMode(id, "agent", false);
    await markRead(id);
    kickAgent(id, publicBaseUrl(c.req.url), body);
    return c.json((await detail(id))!, 200);
  });

  // ── The barber's own assistant ──
  app.openapi(assistantRoute, async (c) => {
    const thread = await assistantThread();
    await markRead(thread.id);
    return c.json(await assistantThreadView(thread), 200);
  });

  app.openapi(assistantSendRoute, async (c) => {
    const thread = await assistantThread();
    await addMessage(thread.id, "staff", c.req.valid("json").body);
    await markRead(thread.id);
    kickAgent(thread.id, publicBaseUrl(c.req.url));
    return c.json(await assistantThreadView(thread), 200);
  });

  app.openapi(assistantThreadsRoute, async (c) => {
    const rows = await query<Thread & { preview: string | null; last_sender: string | null; last_at: string | null }>(
      `SELECT t.*, ${PREVIEW},
         (SELECT m.sender FROM chat_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_sender,
         (SELECT m.created_at FROM chat_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_at
       FROM chat_threads t WHERE t.kind = 'assistant' AND t.last_message_at IS NOT NULL
       ORDER BY t.last_message_at DESC, t.id DESC LIMIT 200`,
    );
    const settings = await getSettings();
    return c.json({
      agent_name: settings.agent_name, configured: agentConfigured(),
      threads: rows.map((t) => {
        const thinking = isThinking(t.id, t.last_sender, t.last_at);
        return {
          id: t.id, title: threadTitle(t), main: t.is_main === 1, preview: (t.preview ?? "").slice(0, 140), last_message_at: t.last_message_at,
          // The dots and the dot badge never show together.
          thinking, unread: !thinking && t.staff_unread > 0,
        };
      }),
    }, 200);
  });

  app.openapi(assistantNewThreadRoute, async (c) => {
    const { body } = c.req.valid("json");
    const thread = await createAssistantThread(body);
    await addMessage(thread.id, "staff", body);
    kickAgent(thread.id, publicBaseUrl(c.req.url));
    return c.json(await assistantThreadView(thread), 200);
  });

  app.openapi(assistantThreadRoute, async (c) => {
    const thread = await assistantThreadById(c.req.valid("param").id);
    if (!thread) return c.json({ error: "Chat not found." }, 404);
    await markRead(thread.id);
    return c.json(await assistantThreadView(thread), 200);
  });

  app.openapi(assistantThreadSendRoute, async (c) => {
    const thread = await assistantThreadById(c.req.valid("param").id);
    if (!thread) return c.json({ error: "Chat not found." }, 404);
    await addMessage(thread.id, "staff", c.req.valid("json").body);
    await markRead(thread.id);
    kickAgent(thread.id, publicBaseUrl(c.req.url));
    return c.json(await assistantThreadView(thread), 200);
  });
}
