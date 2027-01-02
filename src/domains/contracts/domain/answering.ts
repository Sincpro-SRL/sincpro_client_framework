import type {
  Operation,
  OperationOptions,
  OperationTransport,
} from "@sincpro/client-framework/domains/contracts/domain/operation";
import type { Awaitable, Meta } from "@sincpro/criteria";

/**
 * How something is asked, beside what is asked: handed to whoever answers, last. A function of the
 * application passes it on as it is —
 *
 *     (asked, call) => payments.execute(new ListDues(asked), call)
 *
 * — and the reading nobody waits for any more is cancelled, and the write pressed twice is one.
 */
export type UseCaseCall = OperationOptions & {
  /** What its screen adds to every question: the record a list lives under (`{ tenant_id }`). */
  readonly params?: Readonly<Record<string, unknown>> | undefined;
  /** What is known of the structure of what is answered. */
  readonly meta?: Meta | null | undefined;
  /** Who carries a server's operations here. None outside an application (`GlobalContext`). */
  readonly operations?: OperationTransport | undefined;
};

/**
 * Who answers something a screen asks: a function of the application, which executes a use case, or
 * an operation a server publishes in its contract.
 *
 *     search: (asked, call) => payments.execute(new ListDues(asked), call),
 *     search: operations.ListDues,
 *
 * Context: a list and a form asked an entity, and an entity was a server's. What a screen needs is
 * somebody who answers, and it is written where it is asked: nothing is put in between unseen.
 */
export type AnsweredBy<Asked extends readonly unknown[], Answer> =
  Answering<Asked, Answer> | Operation;

/** A function that answers. Written as a method is, so that who answers a `Due` fits where who
 *  answers any record is asked for: a registry holds them all. */
type Answering<Asked extends readonly unknown[], Answer> = {
  answer(...asked: [...Asked, call: UseCaseCall]): Awaitable<Answer>;
}["answer"];

/**
 * What was written, when it is what is expected there; what is expected when it is not, so the compiler
 * points at the piece that does not fit.
 *
 *     commands?: Fitting<Commands, CommandsOfOne<T>>
 *
 * Context: a constraint (`Commands extends CommandsOfOne<T>`) is judged before `T` is known, and a record
 * that is a class or an interface does not fit one of any record. Here it is judged once both are known,
 * and what each command takes and answers stays as it was written.
 */
export type Fitting<Written, Expected> = [Written] extends [Expected] ? Written : Expected;

/** Whether who answers is a server's operation, not a function of the application. */
export function isOperation(given: unknown): given is Operation {
  return (
    typeof given === "object" &&
    given !== null &&
    typeof (given as Partial<Operation>).identity === "string"
  );
}

/** What a use case would do, in the words of whoever would do it: nothing was touched. */
export type Rehearsal = { text: string; data: Record<string, unknown> };

/** Whether who answers says by itself what it would do. Asked to one that does not, a dry run would
 *  be the real one. */
export function canRehearse(given: unknown): given is Operation {
  return isOperation(given) && given.dryRunnable === true;
}

/** Nobody was given to carry a server's operations. */
export class NobodyAnswers extends Error {
  static readonly failureKind = "unavailable";

  constructor(readonly operation: string) {
    super(
      `Nobody answers ${operation} here: give GlobalContext its operations (boundedContextOperations(…)), or a module its bounded contexts`,
    );
    this.name = "NobodyAnswers";
  }
}

/** An operation of a server's contract, carried by whoever does it in this call. */
export async function askOperation<Answer>(
  operation: Operation,
  input: Readonly<Record<string, unknown>>,
  { operations, headers, idempotencyKey, signal }: UseCaseCall,
): Promise<Answer> {
  if (operations === undefined) throw new NobodyAnswers(operation.identity);
  return operations.call<Answer>(operation, input, {
    ...(headers === undefined ? {} : { headers }),
    ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
    ...(signal === undefined ? {} : { signal }),
  });
}

/** What may be told that it changed: a collection or a record, by what it is called. */
type Told = {
  readonly key: string;
  readonly name?: string | undefined;
  readonly search?: unknown;
  readonly get?: unknown;
};

/**
 * What the news that something changed calls it: the name it was given, or what the server's operation
 * that answers it says it is about. One that has neither is called by its key, which no write says: it
 * is how whoever reads a screen again by itself reaches it too.
 */
export function changeNamesOf({ key, name, search, get }: Told): readonly string[] {
  if (name !== undefined) return [name];
  const entities = [search, get].flatMap((one) => (isOperation(one) ? one.entities : []));
  return entities.length === 0 ? [key] : entities;
}
