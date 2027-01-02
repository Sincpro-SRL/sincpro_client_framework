import { timeZoneNow } from "@sincpro/client-framework/domains/common/infrastructure/time";
import {
  isOperation,
  type Operation,
  targeted,
  type UseCaseCall,
  withTargetsOf,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { Entity } from "@sincpro/client-framework/domains/entities/entrypoints";
import { recordKeyOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type CommandOfRecord,
  defineRecord,
  type RecordCall,
  type RecordCommand,
  type RecordDefinition,
  type Rehearsal,
  rehearseOnRecord,
  runOnRecord,
} from "@sincpro/client-framework/domains/records/entrypoints";
import {
  type RetryKeys,
  retryKeys,
} from "@sincpro/client-framework/domains/server/entrypoints";
import {
  type AnyRecord,
  type Awaitable,
  type Filter,
  matches,
  type Meta,
  readFilter,
} from "@sincpro/criteria";

/** When something is offered on a record: a function of it, or a condition read with its structure:
 *  `["state", "=", "open"]`. */
export type OfferedWhen<Record extends object> =
  ((record: Record) => boolean) | Filter<Record>;

/** Whether `record` holds `when`; an expression's «today» is the day it is on the clock in use. */
export function holdsOn<Record extends object>(
  when: OfferedWhen<Record> | undefined,
  record: Record,
  meta: Meta | null,
): boolean {
  if (when === undefined) return true;
  if (typeof when === "function") return when(record);
  if (meta === null) return true;
  return matches(record, readFilter<Record>(when), meta, { timeZone: timeZoneNow() });
}

/** A method of a generated client: it says which operation it calls. */
type ClientMethod = { readonly operation: Operation };

/** What an action on a record says of itself; `Look` is what each platform draws it with. */
export type RecordActionSpec<Record extends object, Look = unknown> = {
  /** Unique among the actions of its entity, and by custom its bounded context's name first:
   *  `payments.charge`. */
  id: string;
  label: string | ((record: Record) => string);
  /**
   * What it does with the record: a command of it, a use case of the application or an operation of
   * the server — itself, or the method of a generated client that calls it. Never its name: one
   * misspelled would compile.
   */
  command: RecordCommand<Record> | ClientMethod;
  /** What it is asked with, beside the record's key and what a person was asked. */
  body?: ((record: Record) => AnyRecord) | undefined;
  /** What it would do, in words, when its command does not say so itself. One that is `destructive`
   *  has one or the other. */
  rehearsal?:
    | ((record: Record, asked: AnyRecord, call: UseCaseCall) => Awaitable<Rehearsal>)
    | undefined;
  /** Offered only on the records that hold it — a hint, never protection: the server decides. */
  when?: OfferedWhen<Record> | undefined;
  /** Offered, and not to be pressed now. */
  disabled?: ((record: Record) => boolean) | undefined;
  /** THE action of the record. */
  primary?: boolean | undefined;
  /** It takes away or undoes: what it would do is asked first, and shown. */
  destructive?: boolean | undefined;
  /** The line under it, where there is room for one. */
  hint?: string | undefined;
  /** An icon, a shortcut, a place: the platform's own. */
  look?: Look | undefined;
};

/** What an action is run with. */
export type ActionCall = Pick<RecordCall, "operations" | "changes" | "signal"> & {
  /** The structure of its record, when the screen has one; else its entity's. */
  readonly meta?: Meta | null | undefined;
  /** What a person was asked for it. */
  readonly asked?: AnyRecord | undefined;
  /** The keys of its gesture on this record: pressed again after no answer came, it is the same one,
   *  and is done once. */
  readonly keys?: RetryKeys | undefined;
};

/** An action on the records of one entity, as a module publishes it (`ApplicationModule.actions`). */
export type RecordAction<Look = unknown> = {
  readonly entity: Entity;
  readonly id: string;
  /** The operation it sends; none when a use case of the application does it. */
  readonly operation: Operation | undefined;
  /** Whether what it would do can be asked before it is done (`rehearse`). */
  readonly isRehearsable: boolean;
  readonly primary: boolean;
  readonly destructive: boolean;
  readonly hint: string | undefined;
  readonly look: Look | undefined;
  labelOn(record: object): string;
  isOfferedOn(record: object, meta: Meta | null): boolean;
  isDisabledOn(record: object): boolean;
  /** What its command is asked for `record`: its key where an operation names it, its `body` and
   *  what a person was asked. */
  inputFor(record: object, meta: Meta | null, asked?: AnyRecord): AnyRecord;
  /** Runs its command on `record`, and answers what it answers. */
  run(record: object, call: ActionCall): Promise<unknown>;
  /** What running it on `record` would do, and nothing is touched. */
  rehearse(record: object, call: ActionCall): Promise<Rehearsal>;
};

/** Whether an operation is told which record it acts on: said before it is sent to nobody. */
function saysWhich(operation: Operation, input: AnyRecord, id: string): void {
  const targets = Object.entries(operation.targets);
  if (targets.length === 0 || targets.some(([, field]) => input[field] !== undefined)) return;
  throw new Error(
    `Action "${id}" sends ${operation.identity}, which acts on ${targets.map(([name]) => name).join(" or ")}: neither the record nor its \`body\` says which`,
  );
}

/**
 * An action on a record, written once: its screen, its row, a menu and the search offer the same
 * one, and run the same command.
 *
 *     export const charge = defineAction(dueEntity, {
 *       id: "payments.charge",
 *       label: "Charge",
 *       command: operations.ChargeDue,
 *       when: ["state", "=", "open"],
 *     });
 *     // a use case of one's own, in the same place
 *     export const settle = defineAction(dueEntity, {
 *       id: "payments.settle",
 *       label: "Settle",
 *       command: (due, asked, call) => payments.execute(new SettleDue(due.id), call),
 *     });
 *     export const module: ApplicationModule<View> = { name: "payments", actions: [charge, settle] };
 *
 *     // whoever draws it, with no word of which of the two it is
 *     if (charge.isOfferedOn(due, meta)) await charge.run(due, { operations, meta });
 *
 * 1. Its command is asked for the record it is pressed on: the key where an operation names it, its
 *    `body`, and what a person was asked.
 * 2. Pressed again after no answer came, it is the same gesture, and is done once.
 * 3. One that destroys says first what it would do: its command, when it is an operation that says
 *    so, or its `rehearsal`.
 *
 * Context: «Charge» was written on the record's screen, again on its row and again in a menu, and
 * the three disagreed on when it is offered. It is data: it draws nothing and runs nothing, so a
 * browser and a phone offer it their own way. A module may publish one on another's entity: whoever
 * owns the record imports nobody.
 */
export function defineAction<Record extends object, Look = unknown>(
  entity: Entity<Record>,
  spec: RecordActionSpec<Record, Look>,
): RecordAction<Look> {
  const { id, label, when, disabled, body, rehearsal, destructive = false } = spec;
  const given = spec.command as CommandOfRecord | ClientMethod | undefined;
  if (given === undefined)
    throw new Error(`Action "${id}" says no \`command\`: it does nothing`);
  const command = "operation" in given ? given.operation : given;
  const operation = isOperation(command) ? command : undefined;
  const isRehearsable = rehearsal !== undefined || operation?.dryRunnable === true;
  if (destructive && operation === undefined && rehearsal === undefined)
    throw new Error(
      `Action "${id}" is destructive, and does not say what it would do: give it \`rehearsal\``,
    );
  const { key, name, meta: own } = entity;
  const of = (entity.record ?? defineRecord({ key, name, meta: own })) as RecordDefinition;
  const said = (record: object, asked: AnyRecord = {}) => ({
    ...body?.(record as Record),
    ...asked,
  });
  const onOf = (record: object, meta: Meta | null | undefined) => ({
    id: recordKeyOf(meta ?? entity, record),
    record,
  });
  const inputFor = (record: object, meta: Meta | null, asked?: AnyRecord) => {
    const input = said(record, asked);
    if (operation === undefined) return input;
    const { id: recordId } = onOf(record, meta);
    const whole = withTargetsOf(
      operation,
      record,
      targeted(name, operation, recordId, input),
    );
    saysWhich(operation, whole, id);
    return whole;
  };
  return {
    entity: entity,
    id,
    operation,
    isRehearsable,
    primary: spec.primary === true,
    destructive,
    hint: spec.hint,
    look: spec.look,
    labelOn: (record) => (typeof label === "function" ? label(record as Record) : label),
    isOfferedOn: (record, meta) => holdsOn(when, record as Record, meta),
    isDisabledOn: (record) => disabled?.(record as Record) === true,
    inputFor,
    async run(record, { meta = null, asked, keys = retryKeys(), ...call }) {
      const input = inputFor(record, meta, asked);
      const idempotencyKey = keys.keyFor(input);
      try {
        const answer = await runOnRecord<unknown>(of, command, onOf(record, meta), input, {
          ...call,
          idempotencyKey,
        });
        keys.settle(null);
        return answer;
      } catch (failure) {
        keys.settle(failure);
        throw failure;
      }
    },
    async rehearse(record, { meta = null, asked, signal, operations }) {
      const input = inputFor(record, meta, asked);
      const call = { signal, operations };
      if (rehearsal !== undefined) return rehearsal(record as Record, input, call);
      if (!isRehearsable) throw new TypeError(`Action "${id}" does not say what it would do`);
      return rehearseOnRecord(of, command, onOf(record, meta), input, call);
    },
  };
}
