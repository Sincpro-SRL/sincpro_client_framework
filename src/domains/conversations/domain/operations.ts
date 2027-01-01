import type { Operation } from "@sincpro/client-framework/domains/contracts/entrypoints";

/**
 * What a server publishes of the conversation of a record (`EntityConversation`, sincpro_framework ≥
 * 3.48) and of its chats (`ChatDirectory`, ≥ 3.51): each operation by what it is for, in the words
 * of the contract.
 */
export const CONVERSATION_ROLES = [
  "timeline",
  "post_message",
  "edit_message",
  "change_message",
  "react_to_message",
  "message_revisions",
  "follow",
  "mark_read",
  "receive_message",
  "open_chat",
  "open_direct_chat",
  "change_chat_members",
  "edit_chat",
  "chat_list",
] as const;

export type ConversationRole = (typeof CONVERSATION_ROLES)[number];

/** The operations of a record's conversation: the ones its server publishes. */
export type ConversationOperations = {
  readonly [Role in ConversationRole]?: Operation | undefined;
};

/** What is said about the records of an entity: any entity — one without a `timeline` has no
 *  conversation, and one without a `chat_list` no chats. */
export type ConversedEntity = {
  /** What one of them is called: what a write to it is told by. */
  readonly name: string;
  readonly conversation?: ConversationOperations | undefined;
};
