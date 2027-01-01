import assert from "node:assert/strict";

import {
  entity,
  operation,
  type OperationTransport,
  records,
} from "@sincpro/client-framework";
import {
  chatOf,
  chatsSource,
  entityConversationSource,
} from "@sincpro/client-framework/records";
import { test } from "vitest";

/**
 * Context: the caller's chats read off the chat entity's roles (sincpro_framework's
 * `ChatDirectory`) and a chat's messages off the same entity — what goes on the wire and what
 * comes back drawn, with no screen.
 */

const of = (identity: string, role: string, query = false, targets = true) =>
  operation({
    identity,
    role,
    query,
    entities: ["Chat"],
    targets: targets ? { Chat: "id" } : {},
    rest: { method: query ? "GET" : "POST", path: `/${identity}` },
  });

const chats = records(entity("chat:chat", { model: "Chat" }), {
  search: of("chat.QuerySearchChats", "search", true, false),
  chat_list: of("chat.QueryMyChats", "chat_list", true, false),
  open_chat: of("chat.CommandOpenChat", "open_chat", false, false),
  open_direct_chat: of("chat.CommandOpenDirectChat", "open_direct_chat", false, false),
  change_chat_members: of("chat.CommandChangeChatMembers", "change_chat_members"),
  edit_chat: of("chat.CommandEditChat", "edit_chat"),
  timeline: of("chat.QueryChatTimeline", "timeline", true),
  post_message: of("chat.CommandPostChatMessage", "post_message"),
});

type Sent = { identity: string; input: Record<string, unknown> };

function transport(answers: Record<string, unknown> = {}): {
  operations: OperationTransport;
  sent: Sent[];
} {
  const sent: Sent[] = [];
  const operations = {
    call: async (op: { identity: string }, input: Record<string, unknown>) => {
      sent.push({ identity: op.identity, input });
      return answers[op.identity] ?? null;
    },
  } as unknown as OperationTransport;
  return { operations, sent };
}

test("a direct chat is titled by the other person, a group by its name, the last thing said by its summary", () => {
  const direct = chatOf(
    {
      chat: { id: "c1", kind: "direct", direct_key: "ana|luis" },
      summary: {
        last_author: "luis",
        last_excerpt: "¿Pagaste?",
        last_at: "2026-12-10T10:00:00Z",
      },
      unread: true,
      notified: 2,
      level: "all",
    },
    "ana",
  );
  const group = chatOf({ chat: { id: "c2", kind: "group", name: "Cobranzas" } }, "ana");
  const piped = chatOf(
    { chat: { id: "c3", kind: "direct", direct_key: "a%7Cb|ana" } },
    "ana",
  );
  assert.equal(piped.title, "a|b");

  assert.equal(direct.title, "luis");
  assert.deepEqual(direct.last, {
    author: "luis",
    excerpt: "¿Pagaste?",
    at: "2026-12-10T10:00:00Z",
  });
  assert.deepEqual([direct.unread, direct.notified], [true, 2]);
  assert.equal(group.title, "Cobranzas");
  assert.equal(group.last, undefined);
  assert.deepEqual([group.unread, group.notified, group.level], [false, 0, "all"]);
});

test("the list asks chat_list by page and kind, and each gesture is its role", async () => {
  const { operations, sent } = transport({
    "chat.QueryMyChats": {
      chats: [
        {
          chat: { id: "c1", kind: "direct", direct_key: "ana|luis" },
          unread: true,
          notified: 1,
        },
      ],
      cursor: "z",
    },
    "chat.CommandOpenDirectChat": {
      chat: { id: "c1", kind: "direct", direct_key: "ana|luis" },
    },
    "chat.CommandOpenChat": { chat: { id: "c9", kind: "channel", name: "general" } },
  });
  const source = chatsSource(operations, chats, { viewer: "ana", size: 20 });
  assert.ok(source?.open && source.openDirect && source.changeMembers && source.edit);

  const page = await source.list(
    { kind: "direct" },
    { signal: new AbortController().signal },
  );
  const direct = await source.openDirect("luis");
  const channel = await source.open({ kind: "channel", name: "general", members: ["luis"] });
  await source.changeMembers("c9", { add: ["eva"] });
  await source.edit("c9", { topic: "Todo" });

  assert.deepEqual(
    page.chats.map((one) => [one.id, one.title, one.notified]),
    [["c1", "luis", 1]],
  );
  assert.equal(page.more, "z");
  assert.equal(direct.title, "luis");
  assert.equal(channel.kind, "channel");
  assert.deepEqual(
    sent.map((one) => one.identity),
    [
      "chat.QueryMyChats",
      "chat.CommandOpenDirectChat",
      "chat.CommandOpenChat",
      "chat.CommandChangeChatMembers",
      "chat.CommandEditChat",
    ],
  );
  assert.deepEqual(sent[0]!.input, { kind: "direct", cursor: null, limit: 20 });
  assert.deepEqual(sent[2]!.input, {
    kind: "channel",
    name: "general",
    topic: "",
    members: ["luis"],
  });
  assert.equal(sent[3]!.input.id, "c9");
  assert.deepEqual(sent[3]!.input.add, ["eva"]);
});

test("without chat_list there are no chats", () => {
  const plain = records(entity("chat:plain", { model: "Chat" }), {
    search: of("chat.QuerySearchChats", "search", true, false),
  });
  assert.equal(chatsSource(transport().operations, plain), undefined);
});

test("a chat's messages are its conversation: a thread is read by its root and a reply posted into it", async () => {
  const { operations, sent } = transport({
    "chat.QueryChatTimeline": {
      entries: [
        {
          id: "m2",
          replies: 3,
          message: {
            id: "m2",
            author: "luis",
            created_at: "2026-12-10T10:00:00Z",
            body: "¿Factura?",
          },
        },
      ],
      root: {
        id: "m2",
        author: "luis",
        created_at: "2026-12-10T10:00:00Z",
        body: "¿Factura?",
      },
    },
  });
  const source = entityConversationSource(operations, chats, { viewer: "ana" });
  assert.ok(source?.thread && source.post);

  const main = await source.read("c1", {}, { signal: new AbortController().signal });
  const thread = await source.thread(
    "c1",
    "m2",
    {},
    { signal: new AbortController().signal },
  );
  await source.post("c1", {
    text: "Hoy",
    format: "plain",
    files: [],
    internal: false,
    blocks: [],
    threadId: "m2",
  });

  assert.equal(main.messages[0]!.replies, 3);
  assert.equal(thread.root?.id, "m2");
  assert.equal(sent[1]!.input.thread_id, "m2");
  assert.equal(sent[2]!.input.thread_id, "m2");
});
