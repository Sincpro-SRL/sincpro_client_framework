import type {
  AnyRecord,
  Criteria,
  Dropped,
  Envelope,
  Meta,
  Page,
  Problem,
} from "@sincpro/criteria";

/**
 * The one seam between this package and a server.
 *
 * Context: a list and a record are the same two questions whatever the wire is — «a page of
 * these, under this criteria» and «this one». REST today; JSON-RPC and gRPC are the other
 * wires sincpro_framework serves. Each of those is
 * one adapter implementing this, and nothing above it changes. A route is a string the adapter
 * understands: a path for REST, a method for RPC.
 *
 * Every adapter throws `TransportError` for a refusal, so a screen explains a failure once
 * whichever wire it came over.
 */
/**
 * The mark of the screens' operations: `screensOperations` answers one it already made, and a
 * wrapper over one (a platform's cache, `guardedTransport`) copies the mark, so the screens are
 * not made twice — one span per screen call, however many wrappers stand between.
 *
 * Context: a mark, not a remembered object — a wrapper is a new object, and the screens context
 * it sits on is the one that answers. A platform's wrapper copies it with `markedAs`.
 */
export const SCREENS: unique symbol = Symbol.for("sincpro.client-framework.screens");

export interface Transport {
  /** A page of records under the criteria. */
  list<T>(
    route: string,
    criteria: Criteria<T>,
    signal?: AbortSignal,
    options?: CallOptions,
  ): Promise<Page<T>>;
  /** One record, with the definition of its model. */
  one<T>(route: string, signal?: AbortSignal, options?: CallOptions): Promise<One<T>>;
  /**
   * A Command — a write, an action, a preview: `method` and its fields (`body`), its answer back,
   * `null` when it answers nothing. Where the fields travel is the wire's: over REST a `DELETE` is
   * read from its URL, so its fields go in the query string; any other method's, in a JSON body.
   */
  send<T>(
    method: Method,
    route: string,
    body: unknown,
    signal?: AbortSignal,
    options?: SendOptions,
  ): Promise<T>;
  /**
   * A read that is neither a page nor one record — a Query of the context's own, `GET /me` —:
   * the route with its parameters already in it (`listRoute`), its answer as it came. Optional,
   * so a transport written before it keeps compiling; call it through `readRoute`.
   */
  read?<T>(route: string, signal?: AbortSignal, options?: CallOptions): Promise<T>;
  /**
   * A file the server streams — an export (`Export[Entity, Streamed]`): the route with its
   * parameters already in it, the bytes as they arrive. Optional, as `read`; call it through
   * `downloadRoute`.
   */
  download?(route: string, signal?: AbortSignal, options?: CallOptions): Promise<Download>;
  /**
   * A file's bytes sent to the link a server handed out for them — sincpro_framework's
   * `PUT /files/uploads/{id}`, or a bucket's presigned URL —: the raw body, never a form, and
   * what the server says it kept. Optional, as `read`; call it through `uploadTo`.
   */
  upload?(
    link: string,
    file: Blob,
    signal?: AbortSignal,
    options?: UploadOptions,
  ): Promise<Uploaded | null>;
}

/**
 * How an upload travels besides its bytes: the call's headers, and who hears how far it got.
 *
 * Context: a picture from a phone takes seconds; a screen shows its bar and lets the person
 * cancel it (the call's `signal`). Where the platform has no way to watch a body leave (no
 * `XMLHttpRequest`), the progress is told once, when it has all gone.
 */
export type UploadOptions = CallOptions & {
  onProgress?: (progress: UploadProgress) => void;
};

/** How many of an upload's bytes have left: `loaded` of `total`. */
export type UploadProgress = { loaded: number; total: number };

/**
 * What sincpro_framework says it kept of an upload (`201`): the key the publication opened, its
 * size, and its type as its bytes say — not as the client named it. A bucket's presigned `PUT`
 * says nothing, and is answered `null`.
 */
export type Uploaded = { key: string; size: number; content_type: string };

/**
 * What a server streams instead of answering JSON — every record of a criteria as Parquet, an
 * Arrow stream or JSON Lines: what it is, the name to save it under, and its bytes.
 *
 * Context: an export is millions of rows, written by the server a page at a time; parsing it as
 * JSON, or holding it whole before the first byte is used, is what it exists to avoid. `body`
 * hands the bytes on as they come — to Arrow JS, to a file — where the platform's fetch streams
 * (a browser); `blob()` reads them all, which is what a phone's fetch can do.
 */
export type Download = {
  /** `"application/vnd.apache.parquet"`, `"application/vnd.apache.arrow.stream"`, `"application/jsonl"`. */
  mediaType: string;
  /** What the server says to save it as (`Content-Disposition`); `""` when it says nothing. */
  filename: string;
  /** The bytes as they arrive; `null` where the platform's fetch has no streams. */
  body: ReadableStream<Uint8Array> | null;
  /** Every byte, at once. */
  blob(): Promise<Blob>;
};

/**
 * How a transport reads a page that came in another format than JSON — Parquet, from
 * `@sincpro/client-framework/parquet` —: the media type, said to the server in `Accept`, and how
 * a body of it becomes the envelope JSON would have sent.
 */
export type Decoder = {
  mediaType: string;
  decode(response: Response): Promise<Envelope & AnyRecord>;
};

/** A download through `transport.download`, or the reason it cannot be, by name. */
export function downloadRoute(
  transport: Transport,
  route: string,
  signal?: AbortSignal,
  options?: CallOptions,
): Promise<Download> {
  if (transport.download === undefined)
    return Promise.reject(
      new Error(`this transport has no download(): it cannot ask GET ${route} — give it one`),
    );
  return transport.download(route, signal, options);
}

/**
 * A file sent through `transport.upload` to the link a server handed out for it, or the reason it
 * cannot be, by name.
 *
 *     const { id } = await client.attachProof({ payment_id });       // the backend publishes it
 *     const kept = await uploadTo(transport, `/files/uploads/${id}`, file, signal, {
 *       onProgress: ({ loaded, total }) => bar.set(loaded / total),
 *     });
 *     await client.confirmProof({ payment_id, upload_id: id });      // the Command names it
 *
 * Context: sincpro_framework takes no file inside a Command (#364): the Command asks for an upload
 * id, the bytes go to it, and the next Command names it — the same request whether the bytes land
 * on the service or on a bucket. A refusal is a `TransportError` whose problem says why by
 * `reason` — `FILE_TOO_LARGE` (`max_bytes`), `FILE_TYPE_NOT_ALLOWED` (`allowed`, `found`),
 * `FILE_EMPTY`, `PUBLICATION_EXPIRED` / `PUBLICATION_USED_UP` (ask for a new id) — read from its
 * `extensions`, never written in the screen.
 */
export function uploadTo(
  transport: Transport,
  link: string,
  file: Blob,
  signal?: AbortSignal,
  options?: UploadOptions,
): Promise<Uploaded | null> {
  if (transport.upload === undefined)
    return Promise.reject(
      new Error(`this transport has no upload(): it cannot send PUT ${link} — give it one`),
    );
  return transport.upload(link, file, signal, options);
}

/**
 * A read through `transport.read`, or the reason it cannot be: a transport that has no `read`
 * is said so by name, never a `TypeError` from somewhere inside a screen.
 */
export function readRoute<T>(
  transport: Transport,
  route: string,
  signal?: AbortSignal,
  options?: CallOptions,
): Promise<T> {
  if (transport.read === undefined)
    return Promise.reject(
      new Error(`this transport has no read(): it cannot ask GET ${route} — give it one`),
    );
  return transport.read<T>(route, signal, options);
}

export type Method = "POST" | "PUT" | "PATCH" | "DELETE";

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
 * What one call carries besides its question: headers of that call alone.
 *
 * Context: the trace and the context of the use case that asked travel with each request
 * (`traceparent`, `sincpro-context`) — and two use cases run at once, so they cannot be the
 * transport's own headers. A transport bound to a use case's execution (`bindTransport`) writes
 * them here; a transport that has nowhere to send headers ignores them.
 */
export type CallOptions = {
  headers?: Readonly<Record<string, string>>;
};

/** One record as sincpro_framework answers it (`ResponseRecord`): the record, its model. */
export type One<T> = {
  record: T;
  meta: Meta | null;
  dropped: Dropped[];
  /** What this caller kept of an edit between requests (sincpro_framework `Drafts`). */
  draft: Draft | null;
};

/** A kept edit: the values typed, the version of the draft, the record version it started on. */
/**
 * The caller's draft of a record (sincpro_framework's `DraftState`): the version the next edit
 * names, the stored version it started from, and whether the record moved on since (`stale`).
 * `values` only when a server answers them apart from the record — sincpro_framework answers the
 * record FROM the draft instead.
 */
export type Draft = {
  values?: Record<string, unknown>;
  version: number;
  origin_version?: number;
  saved_at?: string;
  stale?: boolean;
};

/**
 * A refusal, from any wire. `problem` is what the server said about it (RFC 9457 plus the
 * engine's `kind`, `next_step`, `guidance`) or `null` when it said nothing readable — a proxy's
 * HTML page. `status` is `null` when the request never got an answer.
 */
export class TransportError extends Error {
  constructor(
    readonly route: string,
    readonly status: number | null,
    readonly problem: Problem | null,
    message?: string,
  ) {
    super(
      message ?? problem?.detail ?? problem?.title ?? `${status ?? "no answer"} at ${route}`,
    );
    this.name = "TransportError";
  }
}

/** Carries what `from` is — the screens mark, its name — onto `to`, a wrapper of it; `to` is
 *  answered. */
export function markedAs<T extends { [SCREENS]?: true; readonly name?: string }>(
  to: T,
  from: { [SCREENS]?: true; readonly name?: string },
): T {
  if (from[SCREENS] === true) to[SCREENS] = true;
  if (from.name === undefined || to.name !== undefined) return to;
  return Object.assign(to, { name: from.name });
}
