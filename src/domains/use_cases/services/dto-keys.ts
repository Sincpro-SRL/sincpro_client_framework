import { rebuilt } from "@sincpro/client-framework/domains/common/domain/serialization";
import type { RemoteOperation } from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  type AnyCommand,
  Command,
  COMMAND_IDENTITY,
  type CommandClass,
  type CommandDescriptor,
  type CommandNamed,
  commandOf,
  DomainEvent,
  type DtoKey,
  type EventClass,
  type EventDescriptor,
  type Executable,
} from "@sincpro/client-framework/domains/use_cases/domain/dto";

/** How a DTO travels: a Command to one bus, by its identity; an event to N, by its wire name. */
export type DtoKind = "command" | "event";

/** What a DTO is known by: its kind, its class when it has one, and its wire identity when it has one. */
export type DtoIdentity = {
  readonly kind: DtoKind;
  /** The class it is an instance of; `undefined` for a generated DTO, which is data. */
  readonly type: (abstract new (...args: never[]) => object) | undefined;
  /** A Command's identity (`<context>.<Command>`), an event's wire name; `undefined` when none is declared. */
  readonly wire: string | undefined;
};

export function isEventClass(key: unknown): key is EventClass<DomainEvent> {
  return typeof key === "function" && key.prototype instanceof DomainEvent;
}

export function isCommandClass(key: unknown): key is CommandClass<AnyCommand> {
  return typeof key === "function" && key.prototype instanceof Command;
}

export function isCommandDescriptor(key: unknown): key is CommandDescriptor {
  return (
    key !== null &&
    typeof key === "object" &&
    typeof (key as Partial<CommandDescriptor>).identity === "string"
  );
}

/** Whether `key` is an entry of a contract's `operations`: a Command a server answers. */
export function isOperation(key: unknown): key is RemoteOperation {
  return (
    isCommandDescriptor(key) && typeof (key as Partial<RemoteOperation>).role === "string"
  );
}

export function isEventDescriptor(key: unknown): key is EventDescriptor {
  return (
    key !== null &&
    typeof key === "object" &&
    !isCommandDescriptor(key) &&
    typeof (key as Partial<EventDescriptor>).name === "string"
  );
}

/** Whether `key` is something a service can be registered for. */
export function isDtoKey(key: unknown): key is DtoKey {
  return (
    isCommandClass(key) ||
    isEventClass(key) ||
    isCommandDescriptor(key) ||
    isEventDescriptor(key)
  );
}

/**
 * What a registration key names:
 *
 *     keyIdentity(CommandIssueInvoice)        ->  { kind: "command", type: CommandIssueInvoice, wire: "billing.CommandIssueInvoice" }
 *     keyIdentity(OrderPaid)                  ->  { kind: "event", type: OrderPaid, wire: "shop.order.v1.paid" }
 *     keyIdentity(operations.CommandSendIssue) -> { kind: "command", type: undefined, wire: "project.CommandSendIssue" }
 *     keyIdentity(events.IssueClosed)         ->  { kind: "event", type: undefined, wire: "project.issue.v1.closed" }
 */
export function keyIdentity(key: DtoKey): DtoIdentity {
  if (isEventClass(key)) return { kind: "event", type: key, wire: key.eventName };
  if (isCommandClass(key))
    return { kind: "command", type: key, wire: (key as CommandNamed).commandName };
  if (isCommandDescriptor(key))
    return { kind: "command", type: undefined, wire: key.identity };
  return { kind: "event", type: undefined, wire: key.name };
}

/**
 * What a value being executed is:
 *
 * 1. An instance of a Command or a domain event: its class, and the identity the class declares.
 * 2. A generated Command (`commandOf`): the identity it carries.
 * 3. A generated event: the wire name in its data.
 * Final: `undefined` for anything else — nothing a bus executes.
 */
export function identityOf(executable: unknown): DtoIdentity | undefined {
  if (executable instanceof DomainEvent) {
    const type = executable.constructor as EventClass<DomainEvent>;
    return { kind: "event", type, wire: executable.name || undefined };
  }
  if (executable instanceof Command) {
    const type = executable.constructor as CommandClass<AnyCommand> & CommandNamed;
    return { kind: "command", type, wire: type.commandName };
  }
  if (executable === null || typeof executable !== "object") return undefined;
  const carried = (executable as Partial<Record<typeof COMMAND_IDENTITY, unknown>>)[
    COMMAND_IDENTITY
  ];
  if (typeof carried === "string") return { kind: "command", type: undefined, wire: carried };
  const name = (executable as { name?: unknown }).name;
  if (typeof name === "string" && name !== "")
    return { kind: "event", type: undefined, wire: name };
  return undefined;
}

/**
 * Whether `key` names `executable`: the same class — exactly, a subclass is another DTO — or, for
 * a generated DTO's entry, the same kind and wire identity, be it data or a class that declares it.
 */
export function matches(key: DtoKey, executable: Executable): boolean {
  const known = identityOf(executable);
  if (known === undefined) return false;
  const wanted = keyIdentity(key);
  if (wanted.type !== undefined) return known.type === wanted.type;
  return known.kind === wanted.kind && known.wire === wanted.wire;
}

/** Whether two values being executed are the same DTO. */
function sameDto(left: unknown, right: unknown): boolean {
  const one = identityOf(left);
  const other = identityOf(right);
  if (one === undefined || other === undefined) return false;
  if (one.type !== undefined || other.type !== undefined) return one.type === other.type;
  return one.kind === other.kind && one.wire === other.wire;
}

/** `values` as an instance of `type`: its `static fromJSON` when it has one, else set on one. */
export function instanceOf<T>(
  type: abstract new (...args: never[]) => T,
  values: unknown,
): T {
  if (typeof (type as { fromJSON?: unknown }).fromJSON === "function")
    // eslint-disable-next-line no-restricted-syntax -- a class that says how it is read, checked above
    return rebuilt(values, type as unknown as (values: unknown) => T);
  return Object.assign(Object.create(type.prototype as object) as object, values) as T;
}

/**
 * What an interceptor passed on, as the DTO it received — or `undefined` when it is another:
 *
 *     passedOn(command, command)                       ->  command
 *     passedOn({ ...command, amount: 90 }, command)    ->  that Command, with its new amount
 *     passedOn(new CommandCancel(id), command)         ->  undefined
 *
 * Context: a Command says which one it is by its class or, generated, by the identity its data is
 * tagged with, and no copy of its data takes either along. A copy with other values is what an
 * interceptor writes to change one, so it is that Command. A generated event is its data, its
 * name in it: a copy says by itself which one it is.
 */
export function passedOn(given: Executable, received: Executable): Executable | undefined {
  if (given === received || sameDto(given, received)) return given;
  const { kind, type, wire } = identityOf(received) ?? {};
  const isData =
    given !== null &&
    typeof given === "object" &&
    Object.getPrototypeOf(given) === Object.prototype &&
    !(COMMAND_IDENTITY in given);
  if (!isData || kind !== "command") return undefined;
  if (type !== undefined) return instanceOf(type, given) as AnyCommand;
  return wire === undefined ? undefined : commandOf({ identity: wire }, given);
}

/** A DTO's name for a message: its wire identity, or its class's name. */
export function describeDto(executable: unknown): string {
  const known = identityOf(executable);
  return known?.wire ?? known?.type?.name ?? typeof executable;
}

/**
 * What a bounded context says of a DTO nobody executes in it, and how it gets someone:
 *
 *     noExecutorFor(commandOf(operations.CommandChargeDue, { due_id }), "payments")
 *       ->  No executor registered for payments.CommandChargeDue in «payments»: register …
 */
export function noExecutorFor(executable: unknown, boundedContext: string): string {
  const known = identityOf(executable);
  if (known === undefined)
    return `No executor registered for plain data in «${boundedContext}»: a generated Command is made with commandOf(operations.X, input)`;
  const what = `No executor registered for ${describeDto(executable)} in «${boundedContext}»`;
  return known.kind === "command" && known.type === undefined
    ? `${what}: register its service, or let the server answer it — extend(AnsweredByServer.of(operations))`
    : `${what}: register its service, and load the module that registers it`;
}
