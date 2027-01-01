"use client";

import type {
  Entity,
  EntityOperations,
  Operation,
  Records,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  type BodyOf,
  callFor,
  type CommandAnswer,
  type CommandName,
} from "@sincpro/client-framework/domains/queries/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import {
  type RetryKeys,
  retryKeys,
} from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";
import { useCallback, useRef, useState } from "react";

/** What a Command would do, in the server's words: its dry run's answer. */
export type Rehearsal = { text: string; data: Record<string, unknown> };

/**
 * One Command as a button follows it: run it or rehearse it, whether it is on its way, and why
 * it was refused.
 */
export type CommandState<Answer, Body extends AnyRecord = AnyRecord> = {
  /** Without a body, an empty one: the record may be all it needs. A body given is checked. */
  run: (id?: string, body?: Body) => Promise<Answer | undefined>;
  /** The dry run: what it would do, nothing touched. */
  rehearse: (id?: string, body?: Body) => Promise<Rehearsal | undefined>;
  busy: boolean;
  error: unknown;
  /** The last dry run's answer, until `reset`. */
  rehearsal: Rehearsal | null;
  reset: () => void;
};

/**
 * One Command of an entity: run it, or ask first what it would do.
 *
 * Context: sincpro_framework runs a Command dry when it carries `dry_run: true` (a
 * `DryRunnable`): the handler's `preview` answers what it WOULD do — «provider odoo deletes
 * env-42; its record and history stay» — and nothing is touched. That is the confirmation a
 * destructive action deserves: not «are you sure?», but what is about to happen. forge's
 * console had the backend for it and no screen that asked.
 *
 * One at a time: `busy` turns the button off, because a payment sent twice is two payments. And
 * once sent, the same gesture keeps its `Idempotency-Key` until the server answers: a retry
 * after a dropped request is the same payment, never a second one (`retryKeys`).
 *
 * A generated entity types its Commands by their operations: `useCommand(issues, "send")` exists
 * only when the entity has a `send`, and `.run(id, { mesage })` does not compile. TypeScript
 * infers that only when no type argument is written — `useCommand<Issue, Answer>(…)` stays loose.
 */
export function useCommand<
  T extends AnyRecord,
  Answer = unknown,
  Operations extends EntityOperations = EntityOperations,
  Name extends CommandName<Operations> = CommandName<Operations>,
>(
  entity: Records<T, Operations>,
  name: Name,
): CommandState<CommandAnswer<Answer, Operations, Name>, BodyOf<Operations, Name>> {
  // A name outside the declared ones still reaches here from untyped code: say which.
  const operation: Operation | undefined = entity.operations.commands?.[name];
  if (operation === undefined) throw new Error(`${entity.key} declares no command "${name}"`);
  return useOperationCommand<
    CommandAnswer<Answer, Operations, Name>,
    BodyOf<Operations, Name>
  >(entity, operation);
}

/**
 * One operation of an entity run as a Command on a record — what `useCommand` runs for a declared
 * Command, and `useRecordLifecycle` for the record's own `delete`. `operation` may be absent (an
 * entity that has none): the hook is still called, and running it is refused naming the entity.
 */
export function useOperationCommand<Answer, Body extends AnyRecord = AnyRecord>(
  entity: Pick<Entity, "key" | "model">,
  operation: Operation | undefined,
): CommandState<Answer, Body> {
  const { operations } = useGlobalContext();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [rehearsal, setRehearsal] = useState<Rehearsal | null>(null);
  // One key per gesture, kept while it goes unanswered: «retry» after a dropped request must
  // not run it twice. A dry run touches nothing, so each one gets a key of its own.
  const keys = useRef(retryKeys());

  const send = useCallback(
    async <Answered>(
      id: string | undefined,
      body: AnyRecord,
      gesture: RetryKeys,
    ): Promise<Answered | undefined> => {
      if (operation === undefined) throw new Error(`${entity.key} has no operation for this`);
      setBusy(true);
      setError(null);
      const idempotencyKey = gesture.keyFor({ id, body });
      try {
        const answer = await callFor<Answered>(operations, entity, operation, id, body, {
          idempotencyKey,
        });
        gesture.settle(null);
        return answer;
      } catch (failure) {
        gesture.settle(failure);
        setError(failure);
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [operations, operation, entity],
  );

  return {
    run: (id, body) => send<Answer>(id, body ?? {}, keys.current),
    rehearse: async (id, body) => {
      setRehearsal(null);
      if (operation?.dryRunnable !== true) {
        setError(
          new Error(`${operation?.identity ?? entity.key} does not declare dry-run support`),
        );
        return undefined;
      }
      const answer = await send<Rehearsal>(id, { ...body, dry_run: true }, retryKeys());
      if (answer !== undefined) setRehearsal(answer);
      return answer;
    },
    busy,
    error,
    rehearsal,
    reset: () => {
      setRehearsal(null);
      setError(null);
    },
  };
}
