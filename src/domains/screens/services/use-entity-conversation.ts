"use client";

import type { ConversationSource } from "@sincpro/client-framework/domains/conversations/entrypoints";
import {
  type ConversedEntity,
  entityConversationSource,
} from "@sincpro/client-framework/domains/conversations/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useMemo } from "react";

/**
 * The conversation of `entity`'s records, read off the roles its contract publishes — the source
 * `useConversation` and `useConversationActivity` take. `undefined` for an entity without one.
 *
 *     const source = useEntityConversation(orders, { viewer: me.id, notes: me.staff });
 *     const activity = useConversationActivity(source && { source, author: me.name }, order.id);
 *
 * Context: see `core/entity-conversation.ts`. The operations, the uploads and REST's transport
 * are the provider's (`GlobalContext`); the viewer and whether they write notes are the
 * application's, because who reads is its session's, never the framework's.
 */
export function useEntityConversation(
  entity: ConversedEntity,
  options: { viewer?: string | undefined; notes?: boolean | undefined; size?: number } = {},
): ConversationSource | undefined {
  const { operations, transport, uploads } = useGlobalContext();
  const { viewer, notes, size } = options;
  /* One source per viewer: a new one every render would read the conversation again each time. */
  return useMemo(
    () =>
      entityConversationSource(operations, entity, {
        viewer,
        notes,
        size,
        files:
          transport === undefined || uploads === undefined
            ? undefined
            : { transport, uploads },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- an entity is declared once: by its operations
    [operations, transport, uploads, entity.name, entity.conversation, viewer, notes, size],
  );
}
