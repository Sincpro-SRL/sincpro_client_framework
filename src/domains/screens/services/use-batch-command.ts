"use client";

import type { CollectionDefinition } from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  type CommandAnswer,
  type CommandInput,
  type CommandOfRecord,
  type RecordDefinition,
  runOnRecord,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import {
  type BatchCommandOptions,
  type BatchState,
  useBatch,
} from "@sincpro/client-framework/domains/screens/services/use-batch";
import type { AnyRecord } from "@sincpro/criteria";
import { useCallback } from "react";

/**
 * One command of a record, run once per record of a selection — «Confirmar» on the invoices
 * ticked, «Aprobar» on every payment a filter shows —, one outcome per record.
 *
 *     const confirm = useBatchCommand(invoices, invoice, invoice.commands.confirm);
 *     <Button onPress={() => confirm.run(chosen.selection)}>Confirmar</Button>
 *     <BatchProgress batch={confirm} />      // «2 de 3», then «2 hechos · 1 falló: F-7 — …»
 *
 * Context: `for rec in self` from a screen. The keys come from the selection (`keysOf`: in
 * hand, or read once as references — never more than `limit`); each record is the command run
 * — a use case of its own, traced — with an idempotency key of its own, kept while it goes
 * unanswered (`retryKeys`): a retry after a dropped request is the same confirmation, never a
 * second one. A failure is that record's (`runBatch`); the lists follow every write as they do for
 * one. A command that takes the chosen ones at once is the collection's (`useCollectionCommand`).
 *
 * In order, one at a time, by default: a server is not asked for two hundred writes at once
 * because a person ticked them. `concurrency` changes that.
 */
export function useBatchCommand<T extends object, Command extends CommandOfRecord>(
  collection: CollectionDefinition<T, unknown>,
  record: RecordDefinition<T, unknown>,
  command: Command,
  options: BatchCommandOptions = {},
): BatchState<CommandAnswer<Command>, CommandInput<Command>, T> {
  const { operations, changes } = useGlobalContext();
  const send = useCallback(
    (id: string, body: AnyRecord, idempotencyKey: string) =>
      runOnRecord<CommandAnswer<Command>>(record as RecordDefinition, command, { id }, body, {
        operations,
        changes,
        idempotencyKey,
      }),
    [operations, changes, record, command],
  );
  return useBatch<CommandAnswer<Command>, CommandInput<Command>, T>(
    collection,
    send,
    options,
  );
}
