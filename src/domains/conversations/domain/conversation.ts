import type { Entity } from "@sincpro/client-framework/domains/entities/entrypoints";

/**
 * A RECORD'S CONVERSATION — what people write about it, beside what happened to it.
 *
 * Context: a backend gives its conversation as a `ConversationSource` — how a record's messages
 * are read and written —, the way it hands `uploads`. sincpro_framework's conversation
 * (`EntityConversation`) is read off the entity by `entityConversationSource` /
 * `useEntityConversation`; an application with routes of its own writes its source. The
 * framework keeps the rest, which every application was writing by hand: the reading and its
 * older pages, the message drawn before the server answers, «No se envió · Reintentar»,
 * editing, deleting with undo, pins and reactions, and reading again when the record is
 * written — or, with the provider's `notices`, when anyone writes the conversation: the page
 * says the topic its changes are told on (`live`).
 *
 * The shape of a message is web-ui's (`Message`), written here without importing it: `core/`
 * names no UI.
 */

/** A file a message carries: web-ui's `AttachmentFile`. */
export type ConversationFile = {
  id: string;
  name: string;
  url?: string | undefined;
  type?: string | undefined;
  size?: number | undefined;
  status?: "ready" | "uploading" | "failed" | undefined;
  progress?: number | undefined;
};

/** One emoji given to a message, how many gave it, and whether the viewer did. */
export type ConversationReaction = {
  emoji: string;
  count: number;
  mine?: boolean | undefined;
};

/** A message as web-ui draws it (`Message`): the application maps its own answer to this. */
export type ConversationMessage = {
  id: string;
  author: string;
  /** Who wrote it, by key: two people with one name are two people. */
  authorId?: string | undefined;
  avatar?: string | undefined;
  /** When, as the server sends it: an instant, or a bare day. */
  at: string | number | Date;
  body: string;
  format?: "plain" | "html" | undefined;
  /** An internal note: it stays inside, and the portal never receives it. */
  internal?: boolean | undefined;
  /** The viewer wrote it. */
  mine?: boolean | undefined;
  status?: "pending" | "sent" | "failed" | "read" | undefined;
  files?: readonly ConversationFile[] | undefined;
  reactions?: readonly ConversationReaction[] | undefined;
  reply?: { author: string; excerpt: string } | undefined;
  editedAt?: string | number | Date | undefined;
  deleted?: boolean | undefined;
  pinned?: boolean | undefined;
  /** What it carries besides words — web-ui's `MessageBlock`s, as the application sends them. */
  blocks?: readonly unknown[] | undefined;
  /** How many replies its thread has — a message of the main timeline only. */
  replies?: number | undefined;
  /** The message it replies under, in a thread. Absent: the main timeline. */
  threadId?: string | undefined;
  /** Where it was said, when not in the application: `whatsapp`, `email`… */
  channel?: string | undefined;
};

/** One page of a conversation, oldest first. */
export type ConversationPage = {
  messages: readonly ConversationMessage[];
  /** There are older messages: the cursor that asks for them. Absent: this is the start. */
  older?: string | undefined;
  /** The reader may log internal notes (the staff). Absent: only messages. */
  notes?: boolean | undefined;
  /** The topic the conversation's changes are told on, and where it stood when this page was
   *  read (sincpro_framework's `ChangeNotice`): another position, and the newest page is read
   *  again. Absent: it is read again only after a write of its entity. */
  live?: { topic: string; position: string } | undefined;
  /** A thread's page: the message it started from. */
  root?: ConversationMessage | undefined;
};

/** What a person sends: the composer's draft, as the application's command takes it. */
export type ConversationPost = {
  text: string;
  /** `html` when the box was rich. */
  format: "plain" | "html";
  files: readonly File[];
  /** A note that stays inside. */
  internal: boolean;
  /** The message it answers. */
  replyTo?: string | undefined;
  /** The message it replies under, in a thread. Absent: the main timeline. */
  threadId?: string | undefined;
  /** What the composer's actions added (a template, a meeting). */
  blocks: readonly unknown[];
};

/**
 * The application's conversation: how its record's messages are read and written. Only `read`
 * is required; each other operation it gives turns on its gesture (no `edit`: nobody edits).
 * Each answers when the server did — what it returns is not read: the conversation is read
 * again after a write, the server's word is the one drawn.
 */
export type ConversationSource = {
  /** A page of the record's messages, oldest first. `before`: the cursor of an older page. */
  read: (
    id: string,
    page: { before?: string | undefined },
    options: { signal: AbortSignal },
  ) => Promise<ConversationPage>;
  /** A page of one thread — the replies under `root`, oldest first, and `root` itself. Absent:
   *  the conversation has no threads. */
  thread?:
    | ((
        id: string,
        root: string,
        page: { before?: string | undefined },
        options: { signal: AbortSignal },
      ) => Promise<ConversationPage>)
    | undefined;
  post?: ((id: string, post: ConversationPost) => Promise<unknown>) | undefined;
  edit?:
    | ((id: string, message: ConversationMessage, body: string) => Promise<unknown>)
    | undefined;
  remove?: ((id: string, message: ConversationMessage) => Promise<unknown>) | undefined;
  /** Brings back what `remove` deleted: with it, deleting offers «Deshacer». */
  restore?: ((id: string, message: ConversationMessage) => Promise<unknown>) | undefined;
  pin?:
    | ((id: string, message: ConversationMessage, pinned: boolean) => Promise<unknown>)
    | undefined;
  react?:
    | ((id: string, message: ConversationMessage, emoji: string) => Promise<unknown>)
    | undefined;
  /** The entity whose writes may change it — read again when anyone writes one, as the history. */
  follows?: Pick<Entity, "model"> | undefined;
};

/**
 * A page read again over what was on screen: the newest page as the server says it, and the
 * older pages already loaded kept in front of it (minus what the new page brings again). Read
 * again after a write, a conversation must not lose the older pages someone scrolled up to.
 */
export function refreshed(
  shown: readonly ConversationMessage[],
  page: readonly ConversationMessage[],
): ConversationMessage[] {
  const first = page[0];
  if (first === undefined) return [...page];
  const at = shown.findIndex((one) => one.id === first.id);
  const ids = new Set(page.map((one) => one.id));
  const before = (at === -1 ? [] : shown.slice(0, at)).filter((one) => !ids.has(one.id));
  return [...before, ...page];
}

/** An older page put in front of what is shown, each message once. */
export function withOlder(
  shown: readonly ConversationMessage[],
  older: readonly ConversationMessage[],
): ConversationMessage[] {
  const ids = new Set(shown.map((one) => one.id));
  return [...older.filter((one) => !ids.has(one.id)), ...shown];
}

/**
 * The record's history without the facts that ARE its messages. Where a message is a domain
 * event (a `MessageWritten`), the history reads it too: drawn as an event beside the
 * message, every word showed twice.
 */
export function withoutEchoes<Entry extends { id: string }>(
  events: readonly Entry[] | undefined,
  messages: readonly { id: string }[] | undefined,
): Entry[] | undefined {
  if (events === undefined) return undefined;
  if (messages === undefined || messages.length === 0) return [...events];
  const said = new Set(messages.map((one) => one.id));
  return events.filter((one) => !said.has(one.id));
}

/** The message drawn the moment it is sent, before the server answers — `pending`, its files
 *  uploading. `key` is local: the server's own id arrives with the next reading. */
export function pendingOf(
  post: ConversationPost,
  sender: { key: string; author: string; at: Date },
): ConversationMessage {
  return {
    id: sender.key,
    author: sender.author,
    at: sender.at,
    body: post.text,
    format: post.format,
    internal: post.internal,
    mine: true,
    status: "pending",
    blocks: post.blocks.length === 0 ? undefined : post.blocks,
    files:
      post.files.length === 0
        ? undefined
        : post.files.map((file, index) => ({
            id: `${sender.key}-${String(index)}`,
            name: file.name,
            type: file.type,
            size: file.size,
            status: "uploading" as const,
          })),
  };
}

/** The viewer's emoji on a message, given or taken back — counted as the server will count it. */
export function reacted(
  reactions: readonly ConversationReaction[] | undefined,
  emoji: string,
): ConversationReaction[] {
  const list = [...(reactions ?? [])];
  const at = list.findIndex((one) => one.emoji === emoji);
  const one = list[at];
  if (one === undefined) return [...list, { emoji, count: 1, mine: true }];
  if (one.mine === true) {
    return one.count <= 1
      ? list.filter((_, index) => index !== at)
      : list.map((each, index) =>
          index === at ? { ...each, count: each.count - 1, mine: false } : each,
        );
  }
  return list.map((each, index) =>
    index === at ? { ...each, count: each.count + 1, mine: true } : each,
  );
}
