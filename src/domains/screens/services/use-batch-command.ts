"use client";

import type {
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
  type BatchOptions,
  type BatchState,
  useBatch,
} from "@sincpro/client-framework/domains/screens/services/use-batch";
import type { AnyRecord } from "@sincpro/criteria";
import { useCallback } from "react";

/** A Command run once per record of a selection, as a screen follows it. */
export type BatchCommandState<
  Answer,
  Body extends AnyRecord = AnyRecord,
  T extends AnyRecord = AnyRecord,
> = BatchState<Answer, Body, T>;

/**
 * One Command of an entity, run once per record of a selection — «Confirmar» on the invoices
 * ticked, «Aprobar» on every payment a filter shows —, one outcome per record.
 *
 *     const confirm = useBatchCommand(invoices, "confirm");
 *     <Button onPress={() => confirm.run(chosen.selection)}>Confirmar</Button>
 *     <BatchProgress batch={confirm} />      // «2 de 3», then «2 hechos · 1 falló: F-7 — …»
 *
 * Context: `for rec in self` from a screen. The keys come from the selection (`keysOf`: in
 * hand, or read once as references — never more than `limit`); each record is the Command sent
 * through the screens' operations — a use case of its own, traced — with an idempotency key of
 * its own, kept while it goes unanswered (`retryKeys`): a retry after a dropped request is the
 * same confirmation, never a second one. A failure is that record's (`runBatch`); the lists
 * follow every write as they do for one.
 *
 * In order, one at a time, by default: a server is not asked for two hundred writes at once
 * because a person ticked them. `concurrency` changes that.
 *
 * Not here: a batch the server runs in one request («everything matching» as a criteria) —
 * sincpro_framework#185.
 */
export function useBatchCommand<
  T extends AnyRecord,
  Answer = unknown,
  Operations extends EntityOperations = EntityOperations,
  Name extends CommandName<Operations> = CommandName<Operations>,
>(
  entity: Records<T, Operations>,
  name: Name,
  options: BatchOptions = {},
): BatchCommandState<CommandAnswer<Answer, Operations, Name>, BodyOf<Operations, Name>, T> {
  const operation: Operation | undefined = entity.operations.commands?.[name];
  if (operation === undefined) throw new Error(`${entity.key} declares no command "${name}"`);
  const { operations } = useGlobalContext();
  const send = useCallback(
    (key: string, body: AnyRecord, idempotencyKey: string) =>
      callFor<CommandAnswer<Answer, Operations, Name>>(
        operations,
        entity,
        operation,
        key,
        body,
        {
          idempotencyKey,
        },
      ),
    [operations, entity, operation],
  );
  return useBatch(entity, send, options);
}
