import {
  type Entity,
  type EntityOperations,
  type Operation,
  type OperationTransport,
  type Records,
  targeted,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";

/**
 * THE CALLER'S CHATS, AS sincpro_framework PUBLISHES THEM ON THE CHAT ENTITY.
 *
 * Context: sincpro_framework ≥ 3.51 holds chats with no record behind them — a direct message,
 * a private group, an open channel (`ChatDirectory`) — as an entity with roles of its own:
 * `chat_list` (the caller's chats, newest activity first), `open_chat`, `open_direct_chat`,
 * `change_chat_members` and `edit_chat`. A chat's messages are a record's conversation:
 * `entityConversationSource` over the same entity draws them, threads included.
 *
 *     const chats = chatsSource(operations, chatEntity, { viewer: "ana" });
 *     const page = await chats?.list({}, { signal });     -> the newest fifty, badges and all
 *     const { id } = await chats!.openDirect!("luis");     -> the one chat of ana and luis
 */

/** What the chat entity holds of its roles. */
export type ChatRoles = {
  readonly chat_list?: Operation;
  readonly open_chat?: Operation;
  readonly open_direct_chat?: Operation;
  readonly change_chat_members?: Operation;
  readonly edit_chat?: Operation;
};

/** The chat entity — any entity whose roles include `chat_list`. */
export type ChatEntity = Pick<
  Records<AnyRecord, EntityOperations & ChatRoles>,
  "model" | "operations"
>;

/** Between two people, among some, or open to whoever joins. */
export type ChatKind = "direct" | "group" | "channel";

/** How much a member is told: every post, what names them, nothing. */
export type ChatLevel = "all" | "mentions" | "nothing";

/** One chat of the caller's list, as a screen draws it. */
export type ChatItem = {
  id: string;
  kind: ChatKind;
  /** Its name — for a direct chat, the other person. */
  title: string;
  topic?: string | undefined;
  /** The last thing said in it — absent before its first message. */
  last?: { author: string; excerpt: string; at: string } | undefined;
  /** Something in it the caller has not read. */
  unread: boolean;
  /** The caller's unread notifications in it — the badge. */
  notified: number;
  level: ChatLevel;
  archived: boolean;
};

/** One page of the caller's chats, newest activity first. */
export type ChatsPage = {
  chats: readonly ChatItem[];
  /** There are more: the cursor that asks for them. */
  more?: string | undefined;
};

/** What the caller asks to open: a group or a channel, with its first members. */
export type ChatDraft = {
  kind?: Exclude<ChatKind, "direct"> | undefined;
  name: string;
  topic?: string | undefined;
  members?: readonly string[] | undefined;
};

/**
 * The application's chats: the list, and each gesture its roles turn on — no `open_chat`,
 * nobody opens a group; no `open_direct_chat`, nobody starts a direct message.
 */
export type ChatsSource = {
  list: (
    page: { before?: string | undefined; kind?: ChatKind | undefined },
    options: { signal: AbortSignal },
  ) => Promise<ChatsPage>;
  open?: ((draft: ChatDraft) => Promise<ChatItem>) | undefined;
  openDirect?: ((person: string) => Promise<ChatItem>) | undefined;
  changeMembers?:
    | ((
        id: string,
        change: { add?: readonly string[]; remove?: readonly string[] },
      ) => Promise<unknown>)
    | undefined;
  edit?:
    | ((
        id: string,
        change: { name?: string; topic?: string; archived?: boolean },
      ) => Promise<unknown>)
    | undefined;
  /** The entity whose writes may change it — read again when anyone writes one. */
  follows: Pick<Entity, "model">;
};

/** A chat as sincpro_framework answers it. */
type ChatRecord = {
  id: string;
  kind?: ChatKind;
  name?: string;
  topic?: string;
  direct_key?: string | null;
  archived_at?: string | null;
};

/** One item of `chat_list`'s answer. */
type ListedChat = {
  chat: ChatRecord;
  summary?: {
    last_author?: string;
    last_excerpt?: string;
    last_at?: string | null;
  } | null;
  unread?: boolean;
  notified?: number;
  level?: ChatLevel;
};

/** What a chat write answers. */
type ChatAnswer = { chat: ChatRecord };

const PAGE = 50;

/**
 * A chat as a screen draws it: a direct chat titled by the other person — each person's id is
 * encoded in its key, so an id that holds `|` reads back whole —, the last thing said by its
 * summary.
 *
 *     chatOf({ chat: { id: "c1", kind: "direct", direct_key: "ana|luis" }, unread: true }, "ana")
 *         -> { id: "c1", kind: "direct", title: "luis", unread: true, notified: 0, … }
 */
export function chatOf(listed: ListedChat, viewer: string | undefined): ChatItem {
  const { chat, summary } = listed;
  const kind = chat.kind ?? "group";
  const people = (chat.direct_key ?? "")
    .split("|")
    .filter((one) => one !== "")
    .map((one) => decodeURIComponent(one));
  const other = people.find((one) => one !== viewer) ?? people[0] ?? "";
  return {
    id: chat.id,
    kind,
    title: kind === "direct" ? other : (chat.name ?? ""),
    topic: chat.topic ? chat.topic : undefined,
    last:
      summary == null || !summary.last_excerpt
        ? undefined
        : {
            author: summary.last_author ?? "",
            excerpt: summary.last_excerpt,
            at: summary.last_at ?? "",
          },
    unread: listed.unread === true,
    notified: listed.notified ?? 0,
    level: listed.level ?? "all",
    archived: chat.archived_at != null,
  };
}

/**
 * The caller's chats through the chat entity's roles — `undefined` when it publishes no
 * `chat_list`. Each gesture is there when its operation is.
 *
 * 1. `list`: `chat_list`, a page of `size`, the next by the cursor the last one answered; each
 *    chat drawn by `chatOf`.
 * 2. `open` / `openDirect`: `open_chat` (a group unless the draft says a channel) and
 *    `open_direct_chat` — answered as the chat now is.
 * 3. `changeMembers` / `edit`: one call each, on the chat's key.
 * Final: the source follows the entity — a write to it reads the list again.
 */
export function chatsSource(
  operations: OperationTransport,
  entity: ChatEntity,
  options: { viewer?: string | undefined; size?: number | undefined } = {},
): ChatsSource | undefined {
  const {
    chat_list: list,
    open_chat: open,
    open_direct_chat: direct,
    change_chat_members: members,
    edit_chat: edit,
  } = entity.operations;
  if (list === undefined) return undefined;
  const size = options.size ?? PAGE;
  const answered = (answer: ChatAnswer): ChatItem =>
    chatOf({ chat: answer.chat }, options.viewer);
  return {
    async list(page, { signal }) {
      const answer = await operations.call<{
        chats?: readonly ListedChat[];
        cursor?: string | null;
      }>(
        list,
        { kind: page.kind ?? null, cursor: page.before ?? null, limit: size },
        { signal },
      );
      return {
        chats: (answer.chats ?? []).map((one) => chatOf(one, options.viewer)),
        more: answer.cursor ?? undefined,
      };
    },
    open:
      open === undefined
        ? undefined
        : async (draft) =>
            answered(
              await operations.call<ChatAnswer>(open, {
                kind: draft.kind ?? "group",
                name: draft.name,
                topic: draft.topic ?? "",
                members: [...(draft.members ?? [])],
              }),
            ),
    openDirect:
      direct === undefined
        ? undefined
        : async (person) => answered(await operations.call<ChatAnswer>(direct, { person })),
    changeMembers:
      members === undefined
        ? undefined
        : (id, change) =>
            operations.call(
              members,
              targeted(entity, members, id, {
                add: [...(change.add ?? [])],
                remove: [...(change.remove ?? [])],
              }),
            ),
    edit:
      edit === undefined
        ? undefined
        : (id, change) => operations.call(edit, targeted(entity, edit, id, { ...change })),
    follows: entity,
  };
}
