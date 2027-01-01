import {
  type Operation,
  type OperationOptions,
  type OperationTransport,
  type Records,
  targeted,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";

/** What an operation takes, as its contract types it. */
export type InputOf<OperationType> =
  OperationType extends Operation<infer Input, unknown>
    ? Exclude<Input, undefined>
    : AnyRecord;

/** What an operation answers, as its contract types it. */
export type AnswerOf<OperationType> =
  OperationType extends Operation<unknown, infer Answer> ? Answer : unknown;

/**
 * An operation of an entity called for one record — what a button runs once (`useCommand`) and a
 * batch once per record (`useBatchCommand`): the record's id where the operation names it
 * (`targeted`), beside what the person gave.
 *
 *     await callFor(operations, invoices, invoices.operations.commands.confirm, "F-7", {}, { idempotencyKey })
 *
 * The idempotency key is the caller's: one per gesture and record, kept while it goes unanswered
 * (`retryKeys`).
 */
export function callFor<Answer>(
  transport: OperationTransport,
  entity: Records,
  operation: Operation,
  id: string | undefined,
  input: AnyRecord,
  options: OperationOptions = {},
): Promise<Answer> {
  return entity
    .access(transport)
    .run<Answer>(operation, targeted(entity, operation, id, input), options);
}

/** An entity's Commands by name, as its operations declare them. */
export type CommandsOf<Operations> = Operations extends { readonly commands?: infer Commands }
  ? NonNullable<Commands>
  : never;

/** The names of an entity's Commands. */
export type CommandName<Operations> = keyof CommandsOf<Operations> & string;

/**
 * What a screen gives a Command of an entity: its input, each field optional — the record's key
 * is put where the operation names it (`targeted`), and the server says what is missing.
 */
export type BodyOf<Operations, Name> = Name extends keyof CommandsOf<Operations>
  ? Partial<InputOf<CommandsOf<Operations>[Name]>>
  : AnyRecord;

/** What a Command answers: `Answer` when the screen writes it, else what its operation answers. */
export type CommandAnswer<Answer, Operations, Name> = unknown extends Answer
  ? Name extends keyof CommandsOf<Operations>
    ? AnswerOf<CommandsOf<Operations>[Name]>
    : unknown
  : Answer;
