import { failureOf } from "@sincpro/client-framework/domains/common/domain/failures";
import { isRepeatable } from "@sincpro/client-framework/domains/common/domain/repeatable";
import {
  clientCopy,
  WordedError,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { FileNotSent } from "@sincpro/client-framework/domains/files/entrypoints";
import { fileRefusalOf } from "@sincpro/client-framework/domains/files/entrypoints/internal";
import { errorsByField } from "@sincpro/client-framework/domains/records/domain/refusals";
import { TransportError } from "@sincpro/client-framework/domains/server/entrypoints";

/**
 * What sincpro_framework answers after a refusal of these two kinds when its use case says nothing of
 * its own (`GUIDANCE_OF`): it is told to the program that asked — «show the answer», «send it
 * again» —, and a cashier read it under «The payment is more than what is owed».
 */
const TOLD_TO_PROGRAMS: ReadonlySet<string> = new Set([
  "The request does not fit what the use case takes: correct the fields named and send it again.",
  "La solicitud no encaja con lo que el caso de uso recibe: corrige los campos indicados y envíala de nuevo.",
  "A business rule refused the request: show the answer; the same request is refused the same way.",
  "Una regla del negocio rechazó la solicitud: muestra la respuesta; la misma solicitud se rechaza de la misma forma.",
]);

/** What an engine's own `fetch` throws when there is no network, each in its words: a program that
 *  asks a server by itself throws it as it is. */
const NO_NETWORK =
  /failed to fetch|fetch failed|networkerror|load failed|network request failed/i;

/** An error that says its own kind (`failureKind`, on it or on its class), as client-framework's
 *  errors do (`CircuitOpen`, `JsonRpcError`). */
function declaresKind(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const own = (error as { failureKind?: unknown }).failureKind;
  const ofClass = (error.constructor as { failureKind?: unknown } | undefined)?.failureKind;
  return typeof own === "string" || typeof ofClass === "string";
}

/** What a person is told of a failure, each thing apart. */
interface Told {
  /** What kind of failure it is. */
  heading: string;
  /** What happened this time, when somebody said it. */
  happened?: string | null | undefined;
  /** What to do. */
  next?: string | undefined;
  retryable: boolean;
}

function toldOf(error: unknown): Told {
  const copy = clientCopy().failure;
  // Whatever the wire: a Problem, a status, or a kind the error declares (a circuit open, a
  // JSON-RPC or gRPC error, an adapter's own) — client-framework's one reading of a failure.
  const failure = failureOf(error);
  // One that already speaks to a person: its own words. Retrying asks the same thing again, unless the
  // kind it declares is one that passes.
  if (error instanceof WordedError)
    return {
      heading: error.heading,
      happened: error.message,
      retryable: declaresKind(error) && failure.retryable,
    };
  if (error instanceof TransportError && error.problem !== null) {
    const { kind, title, detail } = error.problem;
    const notTaken = fileRefusalOf(error);
    if (notTaken !== undefined)
      return { heading: copy.kind.invalid, happened: notTaken, retryable: false };
    const guidance = TOLD_TO_PROGRAMS.has(error.problem.guidance ?? "")
      ? undefined
      : error.problem.guidance;
    return {
      heading: copy.kind[kind] ?? title ?? copy.status(error.status ?? 0),
      happened: detail,
      next: copy.next[kind] ?? guidance ?? undefined,
      retryable: failure.retryable,
    };
  }
  // No answer at all — the network down, the server unreachable: it may have run. Said in the
  // copy's words, never the transport's («/v1/facturas got no answer»).
  // What may be asked again whatever came of it, a reading, has nothing to check first.
  if (error instanceof TransportError && error.status === null && isRepeatable(error))
    return { heading: copy.unreachable, next: copy.next.unavailable, retryable: true };
  if (error instanceof TransportError && error.status === null)
    return {
      heading: copy.unreachable,
      happened: copy.kind[failure.kind],
      next: copy.next[failure.kind],
      retryable: failure.retryable,
    };
  // It answered a status and no `Problem`: a proxy, a server that broke. The transport's message is
  // the address that was asked; words an adapter gave are kept.
  if (error instanceof TransportError && error.status !== null) {
    const heading = copy.status(error.status);
    if (error.message !== `${error.status} at ${error.route}`)
      return { heading, happened: error.message, retryable: failure.retryable };
    const kind =
      failure.kind === "unknown_outcome" && isRepeatable(error)
        ? "unavailable"
        : failure.kind;
    return {
      heading,
      happened: copy.kind[kind],
      next: copy.next[kind],
      retryable: failure.retryable,
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  if (declaresKind(error)) {
    const next = copy.next[failure.kind];
    return {
      heading: copy.kind[failure.kind],
      happened: next === undefined ? message : undefined,
      next,
      retryable: failure.retryable,
    };
  }
  if (error instanceof TypeError && NO_NETWORK.test(message))
    return { heading: copy.unreachable, next: copy.next.unavailable, retryable: true };
  return { heading: copy.failed, happened: message, retryable: true };
}

/** One sentence after the other: what a server says often has no full stop. */
function inSentences(...said: (string | null | undefined)[]): string {
  return said
    .filter((one): one is string => Boolean(one))
    .map((one, at, all) => (at < all.length - 1 && !/[.!?…]$/.test(one) ? `${one}.` : one))
    .join(" ");
}

/**
 * What a person reads about a failure: a heading, and a sentence with what happened and what
 * to do. The heading is the client's word for the kind of failure; the sentence is what the
 * server said happened (`detail`) and what to do next — the copy table's for a kind whose next
 * step is always the same, the server's `guidance` for one only the use case knows (`invalid`,
 * `domain`), when the use case wrote it (`TOLD_TO_PROGRAMS`).
 *
 *     explain(new TransportError("/x", 403, { kind: "permission_denied", detail: "No es tu pago.", … }))
 *       -> { heading: "No tenés acceso", sentence: "No es tu pago. Pedí acceso a quien lo administra.",
 *            retryable: false }
 *
 * Context: the transport is @sincpro/client-framework's and speaks no language; how a refusal
 * reads on a screen is the web's, with the words of its copy table. The server's `title` is one
 * per kind and English until the language travels at the edge (sincpro_framework #190), and its
 * default `guidance` too — so the heading and the generic next step are the copy's, and the
 * server's words are kept where only it knows them: what happened, and how to fix a refusal of
 * its own. An application drew its own box because the server's English headed every refusal.
 *
 * A file the service did not take is said in the copy's words too (`fileRefusalOf`), as something
 * to correct — another file, or the same one chosen again —: whoever paid with a photo of 8 MB
 * read «a file is taken up to 5242880 bytes».
 *
 * A request that got no answer (client-framework fails it as a `TransportError` with no status:
 * `unknown_outcome`) is said in the copy's words for its kind — it may have run, so the next step
 * is to read again before repeating it —, never with the transport's own message. A reading
 * changes nothing (`isRepeatable`): it is said to be out of reach, and offers its retry.
 *
 * A status with no `Problem` — a server that broke, a proxy in front of it — is said in the copy's
 * words for the kind its status stands for: `500 at /invoices?criteria=…` tells a person nothing.
 *
 * `unauthenticated` has a fixed next step too: the server's default guidance for it is English,
 * and appended it mixed two languages in one sentence. Its heading does not assume an expired
 * session — on a sign-in form a 401 answers the credentials just typed.
 *
 * Whether to offer «retry» is client-framework's `failureOf`, the same reading a queue and the
 * reporter make: a 404 without a Problem is not retried, a 502 is; an error of another wire or an
 * adapter's own (a circuit open: `unavailable`, and its wait) is headed by the kind it declares
 * instead of «could not reach the server».
 *
 * An error that says nothing of itself — a use case of the application that threw one — says that it
 * could not be done, and its words: there may be no server to speak of.
 */
export function explain(error: unknown): {
  heading: string;
  sentence: string;
  retryable: boolean;
} {
  const { heading, happened, next, retryable } = toldOf(error);
  return { heading, sentence: inSentences(happened, next), retryable };
}

/**
 * The same in one line, where there is no place for a heading: what happened — in the words of who
 * refused, or what kind of failure it was when nobody said — and what to do.
 *
 *     refusalOf(new TransportError("/dues", 503, { kind: "unavailable", … }))
 *       -> "The service is not available. Try again in a few minutes."
 */
export function refusalOf(failure: unknown): string {
  const { heading, happened, next } = toldOf(failure);
  return inSentences(happened || heading, next);
}

/** What a refused save said of each field, by where it points (`pathOf`): the server's word, or that
 *  its file did not arrive. */
export function fieldErrorsOf(failure: unknown): Record<string, string> {
  if (failure instanceof TransportError) return errorsByField(failure.problem?.errors);
  if (failure instanceof FileNotSent)
    return Object.fromEntries(failure.fields.map((name) => [name, failure.message]));
  return {};
}
