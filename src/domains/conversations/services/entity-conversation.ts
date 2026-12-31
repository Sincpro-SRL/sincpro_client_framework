import type {
  ConversationMessage,
  ConversationPage,
  ConversationSource,
} from "@sincpro/client-framework/domains/conversations/domain/conversation";
import {
  type Entity,
  type EntityOperations,
  type Operation,
  type OperationTransport,
  targeted,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { sendFile, type Uploads } from "@sincpro/client-framework/domains/files/entrypoints";
import type { Transport } from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";

/**
 * A RECORD'S CONVERSATION, AS sincpro_framework PUBLISHES IT ON ITS ENTITY.
 *
 * Context: sincpro_framework ≥ 3.48 holds a record's conversation as messages of their own
 * (`EntityConversation`): roles of the record in the contract — `timeline` (its messages,
 * newest first, a page at a time), `post_message`, `edit_message`, `change_message` (delete,
 * restore, pin, unpin) and `react_to_message` —, carried by a generated entity
 * (@sincpro/client-framework ≥ 3.9). The timeline answers the topic its changes are told on and
 * where it stood (≥ 3.49): the page carries them (`live`), and a screen with notices reads again
 * when another person writes. An application only says who the viewer is and whether they write
 * notes.
 *
 *     const source = entityConversationSource(operations, orders, { viewer: "ana", notes: true });
 *     source?.read("0192…", {}, { signal })     -> the newest fifty messages, oldest first
 *
 * The timeline is read with `include_events: false`: the messages alone, filtered by the server,
 * so a page is a full page and its cursor right — the history is drawn apart, by `useHistory`.
 */

/** What an entity holds of its conversation: the operations of each of its roles. */
export type ConversationRoles = {
  readonly timeline?: Operation;
  readonly post_message?: Operation;
  readonly edit_message?: Operation;
  readonly change_message?: Operation;
  readonly react_to_message?: Operation;
};

/** An entity whose conversation is read and written — any entity: one without a `timeline`
 *  has none. */
export type ConversedEntity = Pick<
  Entity<AnyRecord, EntityOperations & ConversationRoles>,
  "model" | "operations"
>;

/** A message as the timeline answers it — sincpro_framework's `Message`, as the reader sees it. */
export type EntityMessage = {
  id: string;
  author?: string | null;
  author_display?: string;
  created_at: string;
  body?: string;
  format?: string;
  internal?: boolean;
  files?: readonly {
    key: string;
    name: string;
    content_type?: string;
    size?: number;
    url?: string | null;
  }[];
  blocks?: readonly unknown[];
  reply_to?: { id: string; author?: string; excerpt?: string } | null;
  edited_at?: string | null;
  deleted_at?: string | null;
  redacted_at?: string | null;
  pinned?: boolean;
  reactions?: readonly { emoji: string; count: number; by: readonly string[] }[];
  /** The message it replies under, in a thread (sincpro_framework ≥ 3.51). */
  thread_id?: string;
  /** Where it was said: `app`, or the channel it came through. */
  channel?: string;
};

/** One entry of a timeline: a message — with its thread's replies —, or one of the record's
 *  events. */
type TimelineEntry = { id: string; message?: EntityMessage | null; replies?: number };

/** What a timeline answers — a thread's page with its root. */
type TimelineAnswer = {
  entries?: readonly TimelineEntry[];
  cursor?: string | null;
  root?: EntityMessage | null;
  topic?: string;
  position?: string;
};

/** Who reads a record's conversation, and what they may write in it. */
export type EntityConversationOptions = {
  /** Who reads — the `author` the server stamps a message with: what makes a message `mine`
   *  and a reaction the viewer's. */
  viewer?: string | undefined;
  /** The viewer writes internal notes. The server keeps the rule (`may`); this only offers the
   *  box. */
  notes?: boolean | undefined;
  /** Where a message's files go before the message names them: the application's uploads and
   *  REST's transport, as a file field's. Without them, a message with files is refused. */
  files?: { transport: Transport; uploads: Uploads } | undefined;
  /** How many messages a page reads. */
  size?: number | undefined;
};

const PAGE = 50;

/**
 * A message as web-ui draws it: by the name it was signed with, its files by the links the
 * server wrote, the viewer's own on their side. A redacted message is drawn deleted.
 *
 *     messageOf({ id: "01", author: "ana", author_display: "Ana", body: "Pagado", … }, "ana")
 *         -> { id: "01", author: "Ana", authorId: "ana", mine: true, body: "Pagado", … }
 */
export function messageOf(
  message: EntityMessage,
  viewer: string | undefined,
  replies?: number,
): ConversationMessage {
  const author = message.author ?? undefined;
  return {
    id: message.id,
    author: message.author_display || author || "",
    authorId: author,
    at: message.created_at,
    body: message.body ?? "",
    format: message.format === "html" ? "html" : "plain",
    internal: message.internal === true,
    mine: viewer !== undefined && author === viewer,
    files: message.files?.map((file) => ({
      id: file.key,
      name: file.name,
      url: file.url ?? undefined,
      type: file.content_type,
      size: file.size,
    })),
    blocks:
      message.blocks === undefined || message.blocks.length === 0
        ? undefined
        : message.blocks,
    reply:
      message.reply_to == null
        ? undefined
        : { author: message.reply_to.author ?? "", excerpt: message.reply_to.excerpt ?? "" },
    editedAt: message.edited_at ?? undefined,
    deleted: message.deleted_at != null || message.redacted_at != null,
    pinned: message.pinned === true,
    reactions: message.reactions?.map((one) => ({
      emoji: one.emoji,
      count: one.count,
      mine: viewer !== undefined && one.by.includes(viewer),
    })),
    replies: replies === undefined || replies === 0 ? undefined : replies,
    threadId: message.thread_id ? message.thread_id : undefined,
    channel: message.channel && message.channel !== "app" ? message.channel : undefined,
  };
}

/** A timeline's answer as a page, oldest first — its messages with their replies, its live
 *  topic, and a thread's root. */
function pageOf(
  answer: TimelineAnswer,
  options: EntityConversationOptions,
): ConversationPage {
  const messages = (answer.entries ?? []).flatMap((entry) =>
    entry.message == null ? [] : [messageOf(entry.message, options.viewer, entry.replies)],
  );
  return {
    messages: messages.reverse(),
    older: answer.cursor ?? undefined,
    notes: options.notes === true,
    live:
      answer.topic === undefined || answer.topic === ""
        ? undefined
        : { topic: answer.topic, position: answer.position ?? "" },
    root: answer.root == null ? undefined : messageOf(answer.root, options.viewer),
  };
}

/**
 * The conversation of `entity`'s records, through the roles its conversation publishes —
 * `undefined` when it publishes no `timeline`. Each gesture is there when its operation is: no
 * `post_message`, nobody writes; no `edit_message`, nobody edits; no `change_message`, nobody
 * deletes or pins; no `react_to_message`, nobody reacts.
 *
 * 1. `read`: the record's timeline with `include_events: false`, a page of `size`, older pages
 *    by the cursor the last one answered; turned oldest first, as a conversation reads — with
 *    the topic and position it answered (`live`), each message with its thread's `replies`.
 *    `thread`: the same over one thread (`thread_id`), with its `root`.
 * 2. `post`: each file sent to the application's uploads first (`sendFile`), then the message
 *    naming them — its text, its format, its note, the message it answers, its thread, its cards.
 * 3. `edit`: the new text, and the files it keeps — every file the message carries, by key.
 * 4. `remove` / `restore` / `pin`: one `change_message` each (`delete`, `restore`, `pin`,
 *    `unpin`); `react`: the viewer's emoji, taken back when it was theirs (`remove`).
 * Final: the source follows the entity — a write to it reads the conversation again.
 */
export function entityConversationSource(
  operations: OperationTransport,
  entity: ConversedEntity,
  options: EntityConversationOptions = {},
): ConversationSource | undefined {
  const {
    timeline,
    post_message: post,
    edit_message: edit,
    change_message: change,
    react_to_message: react,
  } = entity.operations;
  if (timeline === undefined) return undefined;
  const size = options.size ?? PAGE;
  const changed =
    change === undefined
      ? undefined
      : (id: string, message: ConversationMessage, action: string) =>
          operations.call(
            change,
            targeted(entity, change, id, { message_id: message.id, action }),
          );

  return {
    async read(id, page, { signal }) {
      const answer = await operations.call<TimelineAnswer>(
        timeline,
        targeted(entity, timeline, id, {
          include_events: false,
          cursor: page.before ?? null,
          limit: size,
        }),
        { signal },
      );
      return pageOf(answer, options);
    },
    async thread(id, root, page, { signal }) {
      const answer = await operations.call<TimelineAnswer>(
        timeline,
        targeted(entity, timeline, id, {
          include_events: false,
          thread_id: root,
          cursor: page.before ?? null,
          limit: size,
        }),
        { signal },
      );
      return pageOf(answer, options);
    },
    post:
      post === undefined
        ? undefined
        : async (id, message) => {
            const files: string[] = [];
            for (const file of message.files) {
              if (options.files === undefined)
                throw new Error(
                  `${entity.model}'s conversation received a file and has no uploads: give the GlobalContext its uploads and transport`,
                );
              const published = await sendFile(
                options.files.transport,
                options.files.uploads,
                file,
                { entity: entity.model, id, field: "files" },
                { signal: new AbortController().signal },
              );
              if (typeof published.value !== "string")
                throw new Error(
                  `the upload of ${file.name} answered no id: a message names its files by the id their upload answers (\`value\`)`,
                );
              files.push(published.value);
            }
            return operations.call(
              post,
              targeted(entity, post, id, {
                body: message.text,
                format: message.format === "html" ? "html" : "text",
                files,
                blocks: message.blocks,
                internal: message.internal,
                reply_to: message.replyTo ?? "",
                thread_id: message.threadId ?? "",
              }),
            );
          },
    edit:
      edit === undefined
        ? undefined
        : (id, message, body) =>
            operations.call(
              edit,
              targeted(entity, edit, id, {
                message_id: message.id,
                body,
                format: message.format === "html" ? "html" : "text",
                files: (message.files ?? []).map((file) => file.id),
                blocks: message.blocks ?? [],
              }),
            ),
    remove:
      changed === undefined ? undefined : (id, message) => changed(id, message, "delete"),
    restore:
      changed === undefined ? undefined : (id, message) => changed(id, message, "restore"),
    pin:
      changed === undefined
        ? undefined
        : (id, message, pinned) => changed(id, message, pinned ? "pin" : "unpin"),
    react:
      react === undefined
        ? undefined
        : (id, message, emoji) =>
            operations.call(
              react,
              targeted(entity, react, id, {
                message_id: message.id,
                emoji,
                remove: message.reactions?.find((one) => one.emoji === emoji)?.mine === true,
              }),
            ),
    follows: entity,
  };
}
