import type {
  Operation,
  OperationOptions,
  OperationTransport,
  RemoteOperation,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import { mintedInput } from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import { bindable } from "@sincpro/client-framework/domains/server/infrastructure/propagation";

/**
 * The API of a bounded context as its contract describes it: operations, grouped by the entity
 * they work on — `issue.cancel`, `project.edit` — and those of no entity at the top. What a
 * generated `api` is.
 */
export type ApiDescription = { readonly [name: string]: Operation | ApiDescription };

/** What is called to ask an operation: its input — optional when nothing of it is required — and
 *  the call's options, answering the operation's answer. A function of one's own is one too. */
export type CallFunction<I, O> = undefined extends I
  ? (input?: I, options?: OperationOptions) => Promise<O>
  : (input: I, options?: OperationOptions) => Promise<O>;

/** One method of an API: a `CallFunction` that says which operation it calls. `Call<I, O, true>` is
 *  one that only reads: what may be asked by itself, as often as a screen needs. */
export type Call<I, O, OnlyReads extends boolean = boolean> = CallFunction<I, O> & {
  /** Which operation it calls: what a screen's hook, handed the method, knows it by. */
  readonly operation: Operation<I, O, OnlyReads>;
  /** Who answers it, when its transport has a name: its bounded context. */
  readonly answeredBy?: string;
};

/** The methods a description implements: the same groups, each operation a `Call`. */
export type ApiOf<D> = {
  readonly [K in keyof D]: D[K] extends Operation<infer I, infer O, infer OnlyReads>
    ? Call<I, O, OnlyReads>
    : ApiOf<D[K]>;
};

/**
 * What an application changes of an API: a method replaced by one that receives the original and
 * answers what is called instead — the same signature, so whoever uses the API cannot tell.
 *
 *     clientOf(transport, { issue: { get: (original) => (input, options) => cached(input) ?? original(input, options) } })
 */
export type Overrides<A> = {
  readonly [K in keyof A]?: A[K] extends Call<infer I, infer O>
    ? (original: A[K]) => CallFunction<I, O>
    : Overrides<A[K]>;
};

type AnyCall = (input?: unknown, options?: OperationOptions) => Promise<unknown>;
type AnyOverrides = {
  readonly [name: string]: ((original: AnyCall) => AnyCall) | AnyOverrides;
};

function isOperation(entry: Operation | ApiDescription): entry is Operation {
  return typeof (entry as RemoteOperation).identity === "string";
}

/** `call` as the method of `operation`: an override is a function of the application's, never marked. */
function methodOf(
  operation: RemoteOperation,
  answeredBy: string | undefined,
  call: AnyCall,
): AnyCall {
  const method: AnyCall = (input, options) => call(input, options);
  return Object.assign(method, answeredBy ? { operation, answeredBy } : { operation });
}

function callOf(operation: RemoteOperation, transport: OperationTransport): AnyCall {
  return (input, options) =>
    transport.call(operation, mintedInput(operation, input), options);
}

function built(
  description: ApiDescription,
  transport: OperationTransport,
  overrides: AnyOverrides | undefined,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(description).map(([name, entry]): [string, unknown] => {
      const own = overrides?.[name];
      if (!isOperation(entry)) return [name, built(entry, transport, own as AnyOverrides)];
      const { name: answeredBy } = transport;
      const call = methodOf(entry, answeredBy, callOf(entry, transport));
      if (own === undefined) return [name, call];
      const override = (own as (original: AnyCall) => AnyCall)(call);
      return [name, methodOf(entry, answeredBy, override)];
    }),
  );
}

/**
 * The API a description declares, implemented over a transport: each operation a method that
 * calls it by who it is, over whatever wire the transport speaks.
 *
 *     const project = apiOf(api, restOperations(restTransport({ base: "/v1" })));
 *     await project.issue.cancel({ issue_id: "acme-3" });
 *
 * Each method says which operation it is (`project.issue.cancel.operation`) and, over bounded
 * contexts, who answers it (`answeredBy`).
 *
 * Context: the contract already says everything a method does — its input, its answer, the field
 * an edit mints —, so no method is written, generated or by hand: the generator writes the
 * description and its types, and this implements it. Injected into a bounded context, it is
 * built again over the transport bound to each run (`bindable`), overrides included: a replaced
 * method's original carries the run's trace, context and signal too.
 */
export function apiOf<D extends ApiDescription>(
  description: D,
  transport: OperationTransport,
  overrides?: Overrides<ApiOf<D>>,
): ApiOf<D> {
  return bindable(
    transport,
    (wire) => built(description, wire, overrides as AnyOverrides | undefined) as ApiOf<D>,
  );
}
