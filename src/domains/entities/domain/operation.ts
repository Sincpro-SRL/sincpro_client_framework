import { newEntityId } from "@sincpro/client-framework/domains/common/domain/ids";

/**
 * One operation of a remote service, as its client contract names it: who it is, what it does
 * for its entities, and how each wire reaches it. What a generated client's `operations` holds,
 * one entry per Command or Query the backend publishes.
 *
 *     {
 *       identity: "sincpro-forge-project.CommandSendIssue",
 *       role: "command", query: false, entities: ["Issue"], targets: { Issue: "issue_id" },
 *       rest: { method: "POST", path: "/issues/{issue_id}/messages" },
 *       rpc: { method: "project.send_issue" },
 *     }
 */
export type RemoteOperation = {
  /** `<bounded context>.<Command>`: the same on every wire. */
  readonly identity: string;
  /** What it is for its entity: `search`, `get`, `edit`, `export`, `command`… */
  readonly role: string;
  /** It writes nothing: retrying or caching it is safe. */
  readonly query: boolean;
  readonly entities: readonly string[];
  readonly targets: Readonly<Record<string, string>>;
  /** The entities whose target field holds a list of keys (`order_ids`), not one. */
  readonly many?: readonly string[];
  /** It answers bytes as they are produced (an export), not JSON. */
  readonly streamed?: boolean;
  /** The field of its input the client mints when the caller names none — an `edit`'s `id`,
   *  minted as the server would (`newEntityId`) —; `null` when whoever stores it gives the key. */
  readonly mints?: string | null;
  /** Whether it may be run dry: with `dry_run: true` it answers what it would do, and does nothing.
   *  `false` when its contract says it may not; missing when nobody said. */
  readonly dryRunnable?: boolean;
  /** The process it is a step of (`BuyTicket`), when it is one: never offered by itself. */
  readonly interaction?: string;
  readonly rest?: { readonly method: string; readonly path: string };
  readonly rpc?: { readonly method: string };
  readonly grpc?: { readonly method: string };
  readonly mcp?: { readonly tool: string };
};

/**
 * A remote operation with what it takes and what it answers: still data, typed.
 *
 * Context: the contract is the one source of the client — a generated `operations` entry carries
 * its input and its answer as types (`operation<CommandSendIssue, ResponseSendIssue>({…})`), so
 * the API built over it (`apiOf`) is typed without a second, hand-kept interface. `I` includes
 * `undefined` when nothing of the input is required. The two fields are never set. `OnlyReads` is
 * what its `query` says, for the compiler: `true` for one that may be asked by itself.
 */
export type Operation<
  I = unknown,
  O = unknown,
  OnlyReads extends boolean = boolean,
> = RemoteOperation & {
  readonly query: OnlyReads;
  readonly _input?: I;
  readonly _output?: O;
};

/**
 * The operation as it is, typed with its input, its answer and whether it only reads:
 *
 *     operation<CommandReadDue, ResponseReadDue>({ …, query: true })
 *       ->  Operation<CommandReadDue, ResponseReadDue, true>
 *
 * Context: what repeats a question by itself — a screen's hook, a cache — asks for one that only
 * reads, so handing it a charge is an error of the compiler, not a charge per render.
 */
export function operation<I, O>(
  data: RemoteOperation & { readonly query: true },
): Operation<I, O, true>;
export function operation<I, O>(
  data: RemoteOperation & { readonly query: false },
): Operation<I, O, false>;
export function operation<I, O>(data: RemoteOperation): Operation<I, O>;
export function operation(data: RemoteOperation): Operation {
  return data;
}

/**
 * Whether `operation`, asked with `input`, writes: not a query, nor a preview, nor one run dry —
 * those say what a write WOULD do.
 *
 *     writes(payOrder, { order_id: "O-7" })                  ->  true
 *     writes(payOrder, { order_id: "O-7", dry_run: true })   ->  false
 *     writes(sendMail, { dry_run: true })                    ->  true: it is not `dryRunnable`
 *
 * Context: a server that does not know `dry_run` ignores it, and does the whole thing.
 */
export function writes(
  operation: Pick<RemoteOperation, "query" | "role" | "dryRunnable">,
  input: unknown,
): boolean {
  if (operation.query || operation.role === "preview") return false;
  if (operation.dryRunnable === false) return true;
  return ((input ?? {}) as Readonly<Record<string, unknown>>)["dry_run"] !== true;
}

/**
 * `input` as `operation` is sent it: the field it mints (an `edit`'s `id`) filled, as the server
 * would, when the caller names none.
 *
 *     mintedInput(operations.CommandEditProject, { values })  ->  { values, id: "0193…" }
 *     mintedInput(operations.CommandSendIssue, { message })   ->  { message }
 */
export function mintedInput(
  operation: Pick<RemoteOperation, "mints">,
  input: unknown,
): Readonly<Record<string, unknown>> {
  const given = (input ?? {}) as Readonly<Record<string, unknown>>;
  const field = operation.mints;
  return field ? { ...given, [field]: given[field] || newEntityId() } : given;
}

/**
 * The mark of the screens' operations: `screensOperations` answers one it already made, and a
 * wrapper over one (a platform's cache, `guardedTransport`) copies the mark, so the screens are
 * not made twice — one span per screen call, however many wrappers stand between.
 *
 * Context: a mark, not a remembered object — a wrapper is a new object, and the screens context
 * it sits on is the one that answers. A platform's wrapper copies it with `markedAs`.
 */
export const SCREENS: unique symbol = Symbol.for("sincpro.client-framework.screens");

/**
 * What one call carries besides its question: headers of that call alone.
 *
 * Context: the trace and the context of the use case that asked travel with each request
 * (`traceparent`, `sincpro-context`) — and two use cases run at once, so they cannot be the
 * transport's own headers. A transport bound to a use case's execution (`bindableTransport`) writes
 * them here; a transport that has nowhere to send headers ignores them.
 */
export type CallOptions = {
  headers?: Readonly<Record<string, string>>;
};

/**
 * How a Command travels besides its body.
 *
 * Context: sincpro_framework runs a Command declared `@idempotency` once per key (REST: the
 * `Idempotency-Key` header; 400 `IDEMPOTENCY_KEY_MISSING` without it) and answers a repeat with
 * the first answer. That is what makes «retry» safe after a request that got no answer: the
 * server may have created the invoice, and the same key cannot create it twice.
 */
export type SendOptions = CallOptions & {
  /** One per gesture, kept while it is retried — `retryKeys()`. */
  idempotencyKey?: string;
};

/**
 * What one call carries besides its input: its headers (the run's trace and context), what
 * cancels it, and — for a write — the gesture's idempotency key.
 */
export type OperationOptions = SendOptions & { signal?: AbortSignal };

/**
 * Calls an operation of a remote service by who it is — the port every wire implements, and
 * what a generated client is made over:
 *
 *     clientOf(restOperations(restTransport({ base: "/v1" })));    // REST
 *     clientOf(jsonRpcOperations({ endpoint: "/rpc" }));          // JSON-RPC
 *     clientOf(grpcOperations(channel));                          // gRPC — a platform's adapter
 *
 * Context: the contract publishes each operation once, with how every wire reaches it; the
 * generated client names only the operation and its input, never a route, a verb or a method.
 * Which wire it travels on is the adapter an application injects — the backend's, another
 * backend's, a platform's —, so the same client and the same Features run over any of them. An
 * adapter answers the operation's answer as the contract describes it, and fails with errors
 * `failureOf` reads (a `Problem`, or a declared `failureKind`).
 */
export interface OperationTransport {
  /** Set on the screens' operations and on what wraps them (`SCREENS`). */
  [SCREENS]?: true;
  /** Who answers, when it has a name — the bounded contexts of `boundedContextOperations` —: what
   *  tells two servers of the same contract apart where their answers are remembered. */
  readonly name?: string;
  call<T>(operation: RemoteOperation, input: unknown, options?: OperationOptions): Promise<T>;
}

/** An operation the wire an adapter speaks does not publish: a client asked for what is not there. */
export class OperationNotPublished extends Error {
  static readonly failureKind = "not_found";
  readonly reason = "OPERATION_NOT_PUBLISHED";

  constructor(
    readonly operation: string,
    readonly wire: string,
  ) {
    super(`${operation} is not published over ${wire}: its contract has no ${wire} binding`);
    this.name = "OperationNotPublished";
  }
}

/** Whether a value is an `OperationTransport`: what a run binds to itself even without `BIND`. */
export function isOperationTransport(value: unknown): value is OperationTransport {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof (value as Partial<OperationTransport>).call === "function"
  );
}
