import type { One } from "@sincpro/client-framework/client/domain/answer";
import { RecordNotAnswered, recordOf } from "@sincpro/client-framework/client/domain/answer";
import type {
  CallOptions,
  SendOptions,
} from "@sincpro/client-framework/client/domain/operation";
import {
  type Decoder,
  type Download,
  type Method,
  type Transport,
  TransportError,
  type Uploaded,
  type UploadOptions,
} from "@sincpro/client-framework/client/domain/transport";
import {
  definitionOf,
  type DiscoveryDocument,
  modelAt,
} from "@sincpro/client-framework/client/services/discovery";
import { bindableTransport } from "@sincpro/client-framework/client/services/propagation";
import { valuesOf } from "@sincpro/client-framework/common/serialization";
import { type Criteria, type Meta, type Page, readProblem } from "@sincpro/criteria";
import { RestError, restSource } from "@sincpro/criteria/rest";

/**
 * The REST wire of sincpro_framework (`FastApiGateway`).
 *
 * Context: a list is criteria's `restSource` (0.3.1 sends the criteria as plain JSON and joins
 * a route that carries its own query, `/projects?tenant_id=acme` — the two things forge's
 * console found wrong in 0.3.0, fixed there). What this adds is what criteria does not know:
 * one record (`one()`), a write (`send()`, with its `Idempotency-Key`), and its refusals as a
 * `TransportError`, the one error every screen explains.
 *
 * A write's fields travel where the wire reads them. sincpro_framework reads a `DELETE`'s DTO
 * from its URL, as a `GET`'s (`READ_FROM_URL`), and never its body: a field sent there is dropped
 * — or refused with a 422 (`out_of_place`) where the server checks it. So a `DELETE` sends its
 * fields as its query string (`queryOf`) and no body; every other method sends them as a JSON
 * body. Sent in a body, `dry_run` is lost and a rehearsal would run the real delete, and so is
 * `origin_version`, so a stale delete would go through.
 *
 * The fields reach `send` as its `body` whatever the method, and `send` gets the path already
 * filled, so leaving out a key the path took is the caller's, who knows the template: `restOperations` does, and an entity's `delete` puts its key
 * only in the path. A key that travels in both is harmless: the wire reads a `DELETE` as
 * `{**query, **path_params}` — the path wins — and looks for misplaced fields only in its body.
 *
 * A file goes as its own bytes to the link the server handed out for it (`upload`, sincpro_framework
 * #364): a raw `PUT`, never a form, so the same call fills sincpro_framework's
 * `/files/uploads/{id}` and a bucket's presigned URL. It goes over `XMLHttpRequest` where the
 * platform has one, the only way to watch a body leave; `fetch` otherwise.
 *
 * The definition of each model — what a list, a form and a select are built from — is read
 * from the bounded context's discovery document (`document`, `/openapi.json` by default), once,
 * and read again only when an answer says another version of its model (`model_version`); the
 * document is revalidated with its `ETag`, so an unchanged one costs a `304`.
 *
 *     const transport = restTransport({
 *       base: "/v1",
 *       headers: () => ({ Authorization: `Bearer ${session.secret}` }),
 *     });
 */
export type RestOptions = {
  /** Prepended to every route: `"/v1"`, `"https://forge.sincpro.com.bo/v1"`. */
  base?: string;
  /** Sent with every request. A function is called fresh each time — a token that rotates. */
  headers?: Record<string, string> | (() => Record<string, string>);
  /** Defaults to the global `fetch`. Inject one for tests. */
  fetch?: typeof fetch;
  /**
   * The formats besides JSON this transport reads a page in — `[parquetDecoder]` from
   * `@sincpro/client-framework/parquet`. Each is said in `Accept`, so a search that answers its
   * large pages as Parquet does so only to a client that reads it.
   */
  decoders?: readonly Decoder[];
  /** Where the bounded context's discovery document is: `"/openapi.json"` by default, at the
   *  origin of `base`. `null`: none is read, and the definitions come only from `metas`. */
  document?: string | null;
  /**
   * The version of each model the application was written against — the snapshot it was
   * generated from (`versionsOf(contract)`). With it, an answer of another version is told to
   * `onVersionDrift`: the server moved, the generated code did not.
   */
  snapshot?: Readonly<Record<string, string>>;
  /** Called once per model and version the server answers that the snapshot does not hold —
   *  never an error: the screen keeps working on the live definition. */
  onVersionDrift?: (drift: VersionDrift) => void;
  /**
   * What an upload is sent with, to tell its progress: the platform's `XMLHttpRequest` by default
   * (a browser, React Native). `null`, or a platform with none: it goes over `fetch`, and its
   * progress is told once, when it has all gone. Inject one for tests.
   */
  xmlHttpRequest?: XhrConstructor | null;
};

/** The part of `XMLHttpRequest` an upload uses — what a browser and React Native both have. */
export type XhrConstructor = new () => Pick<
  XMLHttpRequest,
  "open" | "setRequestHeader" | "send" | "abort" | "status" | "responseText"
> & {
  upload: { onprogress: ((event: ProgressEvent) => void) | null } | null;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
};

/** A model the server answers at another version than the snapshot the code came from. */
export type VersionDrift = { model: string; snapshot: string; live: string };

/**
 * The name a `Content-Disposition` says to save a file as; `""` when it says none. The encoded
 * form (`filename*=UTF-8'es'informe%20final.parquet`, RFC 5987) wins, its charset and language
 * dropped and its bytes decoded; the plain one (`filename="report 100%.csv"`) is taken as it is.
 */
function filenameOf(disposition: string | null): string {
  const said = disposition ?? "";
  const encoded = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(said);
  if (encoded?.[2] !== undefined) {
    try {
      return decodeURIComponent(encoded[2].trim().replace(/^"|"$/g, ""));
    } catch {
      return encoded[2].trim();
    }
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/i.exec(said);
  return (plain?.[2] ?? plain?.[1] ?? "").trim();
}

/**
 * The fields of a DTO as a query string, the way sincpro_framework's REST wire reads them back
 * (`payload_from_query`): a plain value — text, a number, a boolean — as its text, which the
 * server coerces to the field's type; anything else — a list, an object, a `Money` — as JSON,
 * which it decodes. A value with a wire form of its own is written as that first (`valuesOf`):
 * a `Decimal` as its text, a `Date` as its instant. A field with no value (`undefined`, `null`,
 * `""`) is not sent, and the DTO's default stands — as a filter left blank.
 *
 *     queryOf({ dry_run: true, origin_version: 3, tags: ["a"] })
 *       ->  "dry_run=true&origin_version=3&tags=%5B%22a%22%5D"
 *
 * Context: the client does not know each field's schema, so `null` cannot be told apart: as
 * text it would be the word «null» for a plain field. Left out, the field takes its default.
 */
export function queryOf(fields: Readonly<Record<string, unknown>>): string {
  return new URLSearchParams(
    Object.entries(fields).flatMap(([name, value]) => {
      const wire = value === undefined ? null : valuesOf(value);
      if (wire === null || wire === "") return [];
      return [[name, typeof wire === "object" ? JSON.stringify(wire) : String(wire)]];
    }),
  ).toString();
}

/** `route` with `query` added to the query it may already carry. */
export function withQuery(route: string, query: string): string {
  return query === "" ? route : `${route}${route.includes("?") ? "&" : "?"}${query}`;
}

/**
 * The fields a `DELETE` carries in its URL: its body, which must be a set of fields as the wire
 * writes it — a list or a lone value has no field to put in a query, and dropping it silently is
 * the bug this exists to prevent.
 */
function urlFieldsOf(route: string, body: unknown): Readonly<Record<string, unknown>> {
  if (body === undefined || body === null) return {};
  const fields = valuesOf(body);
  if (fields === null || typeof fields !== "object" || Array.isArray(fields))
    throw new TypeError(
      `DELETE ${route} sends its fields in the URL: its body is an object of them, not ${
        Array.isArray(fields) ? "a list" : typeof fields
      }`,
    );
  return fields;
}

/** The methods of a write sincpro_framework reads from the URL alone (its `READ_FROM_URL`). */
const FROM_URL: ReadonlySet<Method> = new Set(["DELETE"]);

export function urlOf<T>(base: string, route: string, criteria?: Criteria<T>): string {
  const url = `${base}${route}`;
  if (criteria === undefined) return url;
  const joiner = url.includes("?") ? "&" : "?";
  return `${url}${joiner}criteria=${encodeURIComponent(JSON.stringify(criteria))}`;
}

/** The path a route is asked at, without its query: what a document path is matched with. */
function pathOf(url: string): string {
  const path = url.split("?")[0] ?? url;
  return /^https?:\/\//.test(path) ? new URL(path).pathname : path;
}

/**
 * Where an upload's link is, and whether it is this service's: a path from the origin, as
 * sincpro_framework hands its links out (`/files/uploads/{id}`), is at the origin of `base`; a
 * full URL is where it says — a bucket's presigned one, which must get no header of this
 * service's: not its token, and nothing a bucket's CORS would have to allow.
 */
function uploadTarget(base: string, link: string): { url: string; own: boolean } {
  if (!/^https?:\/\//.test(link))
    return {
      url: /^https?:\/\//.test(base) ? new URL(link, base).toString() : link,
      own: true,
    };
  return {
    url: link,
    own: /^https?:\/\//.test(base) && new URL(link).origin === new URL(base).origin,
  };
}

/**
 * A request that got no answer — the network down, the server unreachable — fails as a
 * `TransportError` with no status: `unknown_outcome` (it may have run), what a circuit counts and
 * a stored queue waits on, as JSON-RPC's adapter says it. A cancellation stays itself.
 *
 * Context: `fetch` rejects with a bare `TypeError` («fetch failed», «Failed to fetch»), which
 * `failureOf` can only read as `internal` — a bug of ours, reported, and a queued message set
 * aside offline instead of waiting for the network.
 */
async function answered(route: string, sent: () => Promise<Response>): Promise<Response> {
  try {
    return await sent();
  } catch (error) {
    if ((error as { name?: unknown } | null)?.name === "AbortError") throw error;
    throw new TransportError(route, null, null, `${route} got no answer`);
  }
}

/** What a cancelled upload fails with — what `fetch` fails with: the signal's reason. */
function abortedWith(signal: AbortSignal | undefined): unknown {
  const reason: unknown = signal?.reason;
  return reason instanceof Error
    ? reason
    : Object.assign(new Error("The upload was cancelled"), { name: "AbortError" });
}

/** Where the document is: `document` as given when absolute, else at the origin of `base`. */
function documentUrl(base: string, document: string): string {
  if (/^https?:\/\//.test(document) || !/^https?:\/\//.test(base)) return document;
  return new URL(document, base).toString();
}

export function restTransport(options: RestOptions = {}): Transport {
  const base = options.base ?? "";
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const xhr =
    options.xmlHttpRequest === undefined
      ? (globalThis as { XMLHttpRequest?: XhrConstructor }).XMLHttpRequest
      : (options.xmlHttpRequest ?? undefined);

  const decoders = options.decoders ?? [];
  const accept: Record<string, string> =
    decoders.length === 0
      ? {}
      : { Accept: ["application/json", ...decoders.map((one) => one.mediaType)].join(", ") };
  const own = (): Record<string, string> =>
    typeof options.headers === "function" ? options.headers() : (options.headers ?? {});
  /** A body in a format a decoder reads, read by it; anything else left to JSON. */
  const decode = async (response: Response) => {
    const type = (response.headers.get("content-type") ?? "").split(";")[0]?.trim();
    const decoder = decoders.find((one) => one.mediaType === type);
    return decoder === undefined ? undefined : decoder.decode(response);
  };

  // The discovery document, read once; asked again — with its ETag — when an answer says a
  // version of its model the document did not.
  const located = options.document === null ? null : (options.document ?? "/openapi.json");
  let held: Promise<DiscoveryDocument | null> | undefined;
  let tag: string | null = null;

  function documentRead(fresh: boolean): Promise<DiscoveryDocument | null> {
    if (located === null) return Promise.resolve(null);
    if (held !== undefined && !fresh) return held;
    const before = held;
    held = (async () => {
      try {
        const response = await doFetch(documentUrl(base, located), {
          headers: { ...own(), ...(tag === null ? {} : { "If-None-Match": tag }) },
        });
        if (response.status === 304 && before !== undefined) return await before;
        if (!response.ok) return null;
        tag = response.headers.get("etag");
        return (await response.json()) as DiscoveryDocument;
      } catch {
        return null;
      }
    })();
    return held;
  }

  /** The definition of the model `url` answers; read again when `version` is not the one held. */
  // Each drift is told once: a list read every few seconds would say it on every page.
  const told = new Set<string>();
  function noticeDrift(model: string, live: string | null | undefined): void {
    const snapshot = options.snapshot?.[model];
    if (snapshot === undefined || !live || live === snapshot) return;
    const key = `${model}\u0000${live}`;
    if (told.has(key)) return;
    told.add(key);
    options.onVersionDrift?.({ model, snapshot, live });
  }

  async function definitionAt(
    url: string,
    method: string,
    version: string | null | undefined,
  ): Promise<Meta | null> {
    const published = await documentRead(false);
    if (published === null) return null;
    const name = modelAt(published, pathOf(url), method);
    if (name === undefined) return null;
    noticeDrift(name, version);
    const known = definitionOf(published, name);
    if (known === undefined || !version || known.version === version)
      return known?.meta ?? null;
    const again = await documentRead(true);
    return (again === null ? undefined : definitionOf(again, name))?.meta ?? known.meta;
  }

  /** A request and its answer: a write's body as JSON — none for one read from its URL. */
  async function get(
    route: string,
    url: string,
    signal?: AbortSignal,
    write?: { method: Method; body: unknown; key?: string | undefined },
    call?: CallOptions,
  ): Promise<unknown> {
    const json = write !== undefined && !FROM_URL.has(write.method);
    const headers = write
      ? {
          ...own(),
          ...call?.headers,
          ...(json ? { "Content-Type": "application/json" } : {}),
          ...(write.key === undefined ? {} : { "Idempotency-Key": write.key }),
        }
      : { ...own(), ...call?.headers };
    const response = await answered(route, () =>
      doFetch(url, {
        headers,
        ...(write
          ? { method: write.method, ...(json ? { body: JSON.stringify(write.body) } : {}) }
          : {}),
        ...(signal ? { signal } : {}),
      }),
    );
    const text = await response.text();
    if (!response.ok)
      throw new TransportError(route, response.status, readProblem(text), undefined);
    return text ? JSON.parse(text) : null;
  }

  /** An upload's answer: what the service kept, `null` for a bucket's empty one, or its refusal. */
  function uploaded(link: string, status: number, text: string): Uploaded | null {
    if (status < 200 || status >= 300)
      throw new TransportError(link, status, readProblem(text), undefined);
    return text ? (JSON.parse(text) as Uploaded) : null;
  }

  /** The bytes over `fetch`: all at once, the progress told when they have gone. */
  async function uploadByFetch(
    link: string,
    url: string,
    file: Blob,
    headers: Record<string, string>,
    signal: AbortSignal | undefined,
    onProgress: UploadOptions["onProgress"],
  ): Promise<Uploaded | null> {
    const response = await answered(link, () =>
      doFetch(url, {
        method: "PUT",
        headers,
        body: file,
        ...(signal ? { signal } : {}),
      }),
    );
    const text = await response.text();
    const answer = uploaded(link, response.status, text);
    onProgress?.({ loaded: file.size, total: file.size });
    return answer;
  }

  /** The bytes over `XMLHttpRequest`, telling how far they got; cancelled with `signal`. */
  function uploadByXhr(
    Xhr: XhrConstructor,
    link: string,
    url: string,
    file: Blob,
    headers: Record<string, string>,
    signal: AbortSignal | undefined,
    onProgress: UploadOptions["onProgress"],
  ): Promise<Uploaded | null> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(abortedWith(signal));
      const request = new Xhr();
      const cancel = () => request.abort();
      const settled = () => signal?.removeEventListener("abort", cancel);
      request.open("PUT", url);
      for (const [name, value] of Object.entries(headers))
        request.setRequestHeader(name, value);
      if (onProgress !== undefined && request.upload !== null)
        request.upload.onprogress = (event) =>
          onProgress({
            loaded: event.loaded,
            total: event.lengthComputable ? event.total : file.size,
          });
      request.onload = () => {
        settled();
        try {
          resolve(uploaded(link, request.status, request.responseText));
        } catch (error) {
          reject(error);
        }
      };
      request.onerror = () => {
        settled();
        reject(new TransportError(link, null, null, `no answer to PUT ${link}`));
      };
      request.onabort = () => {
        settled();
        reject(abortedWith(signal));
      };
      signal?.addEventListener("abort", cancel, { once: true });
      request.send(file);
    });
  }

  return bindableTransport({
    async upload(
      link: string,
      file: Blob,
      signal?: AbortSignal,
      call?: UploadOptions,
    ): Promise<Uploaded | null> {
      const target = uploadTarget(base, link);
      // The bytes' own type, as a bucket's presigned PUT expects; the service judges them anyway.
      const headers = {
        ...(target.own ? { ...own(), ...call?.headers } : {}),
        ...(file.type ? { "Content-Type": file.type } : {}),
      };
      return xhr === undefined
        ? uploadByFetch(link, target.url, file, headers, signal, call?.onProgress)
        : uploadByXhr(xhr, link, target.url, file, headers, signal, call?.onProgress);
    },

    async list(route, criteria, signal, call) {
      const source = restSource<never>(`${base}${route}`, {
        // Only a page may come in another format: the decoders are said here, and nowhere else.
        headers: () => ({ ...accept, ...own(), ...call?.headers }),
        fetch: doFetch,
        ...(decoders.length === 0 ? {} : { decode }),
      });
      try {
        // A grouped question is answered with the groups, as sincpro_framework's `Search`
        // answers it on the same route (3.37.2) and `memoryTransport` does: read by name.
        const grouped = ((criteria as Criteria).grouping?.group_by?.length ?? 0) > 0;
        const page = grouped
          ? ((await source.group!(criteria as never, signal)) as Page<never>)
          : await source.read(criteria as never, signal);
        return {
          ...page,
          meta: page.meta ?? (await definitionAt(`${base}${route}`, "get", page.version)),
        };
      } catch (error) {
        if (error instanceof RestError)
          throw new TransportError(route, error.status, error.problem, undefined);
        throw error;
      }
    },

    async read<T>(route: string, signal?: AbortSignal, call?: CallOptions): Promise<T> {
      return (await get(route, urlOf(base, route), signal, undefined, call)) as T;
    },

    async download(
      route: string,
      signal?: AbortSignal,
      call?: CallOptions,
    ): Promise<Download> {
      const response = await answered(route, () =>
        doFetch(urlOf(base, route), {
          headers: { ...own(), ...call?.headers },
          ...(signal ? { signal } : {}),
        }),
      );
      if (!response.ok)
        throw new TransportError(
          route,
          response.status,
          readProblem(await response.text()),
          undefined,
        );
      return {
        mediaType: (response.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "",
        filename: filenameOf(response.headers.get("content-disposition")),
        body: response.body,
        blob: () => response.blob(),
      };
    },

    async one<T>(route: string, signal?: AbortSignal, call?: CallOptions): Promise<One<T>> {
      const answer = (await get(
        route,
        urlOf(base, route),
        signal,
        undefined,
        call,
      )) as Record<string, unknown>;
      const meta = await definitionAt(
        urlOf(base, route),
        "get",
        answer["model_version"] as string | undefined,
      );
      try {
        return recordOf<T>(answer, meta, route);
      } catch (error) {
        if (error instanceof RecordNotAnswered)
          throw new TransportError(route, 200, null, error.message);
        throw error;
      }
    },

    async send<T>(
      method: Method,
      route: string,
      body: unknown,
      signal?: AbortSignal,
      sending?: SendOptions,
    ) {
      // A DELETE is read from its URL: its fields go in the query, and it has no body.
      const url = urlOf(
        base,
        FROM_URL.has(method) ? withQuery(route, queryOf(urlFieldsOf(route, body))) : route,
      );
      return (await get(
        route,
        url,
        signal,
        { method, body, key: sending?.idempotencyKey },
        sending,
      )) as T;
    },
  });
}
