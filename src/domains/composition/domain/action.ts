import { timeZoneNow } from "@sincpro/client-framework/domains/common/infrastructure/time";
import {
  type Operation,
  type Records,
  targeted,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { recordKeyOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import { withTargetsOf } from "@sincpro/client-framework/domains/records/entrypoints";
import { type AnyRecord, type Expression, matches, type Meta } from "@sincpro/criteria";

/** When something is offered on a record: a function of it, or an expression read with its model. */
export type OfferedWhen<Record extends AnyRecord> =
  ((record: Record) => boolean) | Expression<Record>;

/** Whether `record` holds `when`; an expression's «today» is the day it is on the clock in use. */
export function holdsOn<Record extends AnyRecord>(
  when: OfferedWhen<Record> | undefined,
  record: Record,
  meta: Meta | null,
): boolean {
  if (when === undefined) return true;
  if (typeof when === "function") return when(record);
  return meta === null || matches(record, when, meta, { timeZone: timeZoneNow() });
}

/** The operation an action sends: a method of a client, that says which one it calls, or the
 *  operation as its entity declares it. Never its name: one misspelled would compile. */
export type ActionOperation =
  Operation | (((...given: never[]) => unknown) & { readonly operation?: Operation });

/** What an action on a record says of itself; `Look` is what each platform draws it with. */
export type RecordActionSpec<Record extends AnyRecord, Look = unknown> = {
  /** Unique among the actions of its entity, and by custom its bounded context's name first:
   *  `payments.charge`. */
  id: string;
  label: string | ((record: Record) => string);
  command: ActionOperation;
  /** What it is sent with, beside the record's key and what a person was asked. */
  body?: ((record: Record) => AnyRecord) | undefined;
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

/** An action on the records of one entity, as a module publishes it (`ApplicationModule.actions`). */
export type RecordAction<Look = unknown> = {
  readonly entity: Records;
  readonly id: string;
  readonly operation: Operation;
  readonly primary: boolean;
  readonly destructive: boolean;
  readonly hint: string | undefined;
  readonly look: Look | undefined;
  labelOn(record: AnyRecord): string;
  isOfferedOn(record: AnyRecord, meta: Meta | null): boolean;
  isDisabledOn(record: AnyRecord): boolean;
  /** What its operation is asked for `record`: its key where the operation names it, its `body`
   *  and what a person was asked. */
  inputFor(record: AnyRecord, meta: Meta | null, asked?: AnyRecord): AnyRecord;
};

/**
 * An action on a record, written once: its screen, its row, a menu and the search offer the same
 * one, and execute the same use case.
 *
 *     export const charge = defineAction(dues, {
 *       id: "payments.charge",
 *       label: "Charge",
 *       command: paymentsClient.due.charge,
 *       when: { field: "state", operator: "=", value: "open" },
 *     });
 *     export const payments: ApplicationModule<View> = { name: "payments", actions: [charge] };
 *
 *     charge.isOfferedOn(due, meta);
 *     await operations.call(charge.operation, charge.inputFor(due, meta), { idempotencyKey });
 *
 * Context: «Charge» was written on the record's screen, again on its row and again in a menu, and
 * the three disagreed on when it is offered. It is data: it draws nothing and runs nothing, so a
 * browser and a phone offer it their own way. A module may publish one on another's entity: whoever
 * owns the record imports nobody.
 */
export function defineAction<Record extends AnyRecord, Look = unknown>(
  entity: Records<Record>,
  spec: RecordActionSpec<Record, Look>,
): RecordAction<Look> {
  const { id, label, command, body, when, disabled } = spec;
  // A method of a client says which operation it calls; a function of one's own calls none.
  const operation = typeof command === "function" ? command.operation : command;
  if (operation === undefined)
    throw new Error(
      `Action "${id}" sends nothing: give its \`command\` a method of a client (clientOf(…)) or an operation of ${entity.key}`,
    );
  // What is asked of an action is a record of its entity, whoever draws it.
  return {
    entity: entity,
    id,
    operation,
    primary: spec.primary === true,
    destructive: spec.destructive === true,
    hint: spec.hint,
    look: spec.look,
    labelOn: (record) => (typeof label === "function" ? label(record as Record) : label),
    isOfferedOn: (record, meta) => holdsOn(when, record as Record, meta),
    isDisabledOn: (record) => disabled?.(record as Record) === true,
    inputFor(record, meta, asked = {}) {
      const input = withTargetsOf(
        operation,
        record,
        targeted(entity, operation, recordKeyOf(meta ?? entity, record), {
          ...body?.(record as Record),
          ...asked,
        }),
      );
      const targets = Object.entries(operation.targets);
      if (targets.length > 0 && !targets.some(([, field]) => input[field] !== undefined))
        throw new Error(
          `Action "${id}" sends ${operation.identity}, which acts on ${targets.map(([model]) => model).join(" or ")}: neither the record nor its \`body\` says which`,
        );
      return input;
    },
  };
}
