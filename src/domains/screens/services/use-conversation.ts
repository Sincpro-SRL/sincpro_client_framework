"use client";

import {
  type ConversationMessage,
  type ConversationPost,
  type ConversationSource,
  pendingOf,
  reacted,
  refreshed,
  withOlder,
} from "@sincpro/client-framework/domains/conversations/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import { useCallback, useEffect, useRef, useState } from "react";

/** A message sent and not answered yet: what it showed, and what to send again. */
type Sending = { message: ConversationMessage; post: ConversationPost; done: boolean };

/**
 * A record's conversation as web-ui's chatter and chat draw it: its messages, and each gesture
 * its source answers.
 */
export type Conversation = {
  /** Oldest first, what is sending at the end. `undefined` while it is not read, without a
   *  source or a saved record, or when it cannot be read — never an empty one that lies. */
  messages: ConversationMessage[] | undefined;
  /** The reader may log internal notes. */
  notes: boolean;
  /** There are older messages to ask for. */
  hasOlder: boolean;
  loadingOlder: boolean;
  loadOlder: () => void;
  /** Read it again — after the application wrote it some other way. */
  reload: () => void;
  /** The gestures the source answers; absent when it does not. */
  post?: ((post: ConversationPost) => Promise<void>) | undefined;
  retry?: ((message: ConversationMessage) => void) | undefined;
  edit?: ((message: ConversationMessage, body: string) => Promise<void>) | undefined;
  /** Deletes it, and answers how to bring it back when the source can. */
  remove?: ((message: ConversationMessage) => Promise<(() => void) | undefined>) | undefined;
  pin?: ((message: ConversationMessage, pinned: boolean) => void) | undefined;
  react?: ((message: ConversationMessage, emoji: string) => void) | undefined;
};

/**
 * A record's conversation: read, paged back, written — what web-ui's chatter (`Record.Activity`
 * `messages`) and chat (`ChatThread`) draw.
 *
 *     const conversation = useConversation(orderMessages, order.id, { author: me.name });
 *
 * Context: see `core/conversation.ts`. What a send does, in order: the message is drawn at once
 * (`pending`), the source sends it, the conversation is read again and the server's message
 * replaces it; a refusal leaves it on screen as `failed` with its words, and `retry` sends the
 * same post again — nothing a person wrote is lost to a dropped connection. Editing, pinning
 * and reacting draw the change first and read again if the server refuses it. It reads again
 * when anyone writes the entity the source `follows`, and on another context, like the history
 * — and, when the page names its topic (`live`) and the provider has `notices`, when anyone,
 * anywhere, writes the conversation.
 */
export function useConversation(
  source: ConversationSource | undefined,
  id: string,
  options: { author?: string | undefined } = {},
): Conversation {
  const { context, notices } = useGlobalContext();
  const [live, setLive] = useState<{ topic: string; position: string } | undefined>(
    undefined,
  );
  const [shown, setShown] = useState<ConversationMessage[] | undefined>(undefined);
  const [older, setOlder] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState<Sending[]>([]);
  const [asked, setAsked] = useState(0);
  const writes = useWrites(source === undefined || id === "" ? undefined : source.follows);
  /* The latest of each, for a callback that runs after its render (a retry, an undo). */
  const latest = useLatest({ source, id });
  const counter = useRef(0);

  useEffect(() => {
    if (source === undefined || id === "") {
      setShown(undefined);
      return;
    }
    const aborter = new AbortController();
    source.read(id, {}, { signal: aborter.signal }).then(
      (page) => {
        if (aborter.signal.aborted) return;
        setShown((current) =>
          current === undefined ? [...page.messages] : refreshed(current, page.messages),
        );
        setOlder((current) => current ?? page.older);
        setNotes(page.notes === true);
        setLive(page.live);
        /* What was sent is in the server's page now: its local copy goes. */
        setSending((list) => list.filter((one) => !one.done));
      },
      () => aborter.signal.aborted || setShown(undefined),
    );
    return () => aborter.abort();
  }, [source, id, writes, context, asked]);

  /* Another record: nothing of the last one stays. */
  useEffect(() => {
    setShown(undefined);
    setOlder(undefined);
    setSending([]);
    setLive(undefined);
  }, [id]);

  /* Someone wrote it — another person, another device: the newest page is read again, over
     what is shown. The position is the one this page was read at. */
  const topic = live?.topic;
  const position = live?.position;
  useEffect(() => {
    if (notices === undefined || topic === undefined || position === undefined) return;
    return notices.watch(topic, position, () => setAsked((count) => count + 1));
  }, [notices, topic, position]);

  const reload = useCallback(() => setAsked((count) => count + 1), []);

  const loadOlder = useCallback(() => {
    const { source: from, id: of } = latest.current;
    if (from === undefined || older === undefined || loadingOlder) return;
    setLoadingOlder(true);
    const aborter = new AbortController();
    from.read(of, { before: older }, { signal: aborter.signal }).then(
      (page) => {
        setShown((current) => withOlder(current ?? [], page.messages));
        setOlder(page.older);
        setLoadingOlder(false);
      },
      () => setLoadingOlder(false),
    );
  }, [latest, older, loadingOlder]);

  const patch = (key: string, change: Partial<ConversationMessage>) =>
    setShown((current) =>
      current?.map((one) => (one.id === key ? { ...one, ...change } : one)),
    );

  const send = useCallback(
    async (item: Sending) => {
      const { source: from, id: of } = latest.current;
      if (from?.post === undefined) return;
      const key = item.message.id;
      setSending((list) =>
        list.map((one) =>
          one.message.id === key
            ? { ...one, message: { ...one.message, status: "pending" } }
            : one,
        ),
      );
      try {
        await from.post(of, item.post);
        setSending((list) =>
          list.map((one) => (one.message.id === key ? { ...one, done: true } : one)),
        );
        setAsked((count) => count + 1);
      } catch {
        setSending((list) =>
          list.map((one) =>
            one.message.id === key
              ? {
                  ...one,
                  message: {
                    ...one.message,
                    status: "failed",
                    files: one.message.files?.map((file) => ({
                      ...file,
                      status: "failed" as const,
                    })),
                  },
                }
              : one,
          ),
        );
      }
    },
    [latest],
  );

  const post = useCallback(
    async (what: ConversationPost) => {
      counter.current += 1;
      const item: Sending = {
        message: pendingOf(what, {
          key: `sending-${String(counter.current)}`,
          author: options.author ?? "",
          at: new Date(),
        }),
        post: what,
        done: false,
      };
      setSending((list) => [...list, item]);
      /* The composer clears at once: the words are on screen, and kept if it fails. */
      void send(item);
    },
    [options.author, send],
  );

  const retry = useCallback(
    (message: ConversationMessage) => {
      const item = sending.find((one) => one.message.id === message.id);
      if (item !== undefined) void send(item);
    },
    [sending, send],
  );

  const edit = useCallback(
    async (message: ConversationMessage, body: string) => {
      const { source: from, id: of } = latest.current;
      if (from?.edit === undefined) return;
      patch(message.id, { body, editedAt: new Date() });
      try {
        await from.edit(of, message, body);
      } catch {
        setAsked((count) => count + 1);
      }
    },
    [latest],
  );

  const remove = useCallback(
    async (message: ConversationMessage) => {
      const { source: from, id: of } = latest.current;
      if (from?.remove === undefined) return undefined;
      patch(message.id, { deleted: true });
      try {
        await from.remove(of, message);
      } catch {
        setAsked((count) => count + 1);
        return undefined;
      }
      const restore = from.restore;
      if (restore === undefined) return undefined;
      return () => {
        patch(message.id, { deleted: false });
        restore(of, message).then(
          () => setAsked((count) => count + 1),
          () => setAsked((count) => count + 1),
        );
      };
    },
    [latest],
  );

  const pin = useCallback(
    (message: ConversationMessage, pinned: boolean) => {
      const { source: from, id: of } = latest.current;
      if (from?.pin === undefined) return;
      patch(message.id, { pinned });
      from.pin(of, message, pinned).catch(() => setAsked((count) => count + 1));
    },
    [latest],
  );

  const react = useCallback(
    (message: ConversationMessage, emoji: string) => {
      const { source: from, id: of } = latest.current;
      if (from?.react === undefined) return;
      patch(message.id, { reactions: reacted(message.reactions, emoji) });
      from.react(of, message, emoji).catch(() => setAsked((count) => count + 1));
    },
    [latest],
  );

  const messages =
    shown === undefined
      ? undefined
      : sending.length === 0
        ? shown
        : [...shown, ...sending.map((one) => one.message)];

  return {
    messages,
    notes,
    hasOlder: older !== undefined,
    loadingOlder,
    loadOlder,
    reload,
    post: source?.post === undefined ? undefined : post,
    retry: source?.post === undefined ? undefined : retry,
    edit: source?.edit === undefined ? undefined : edit,
    remove: source?.remove === undefined ? undefined : remove,
    pin: source?.pin === undefined ? undefined : pin,
    react: source?.react === undefined ? undefined : react,
  };
}
