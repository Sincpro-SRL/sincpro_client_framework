import assert from "node:assert/strict";

import {
  BoundedContext,
  CircuitBreaker,
  Command,
  configureProcess,
  Feature,
  guardedTransport,
  memoryTransport,
  restTransport,
  screensTransport,
  type Transport,
  TransportError,
  type Uploaded,
  type UploadProgress,
  uploadTo,
  valuesOf,
  type XhrConstructor,
} from "@sincpro/client-framework";
import { memoryTracer } from "@sincpro/client-framework/testing";
import { readProblem } from "@sincpro/criteria";
import { beforeEach, test } from "vitest";

/*
 * sincpro_framework takes a file as its own bytes (#364, #366): a Command asks for an upload id,
 * the bytes go raw to `PUT /files/uploads/{id}` — the same request as a bucket's presigned PUT —
 * and the next Command names the id. Each refusal is a problem that says why by `reason`.
 */

type Sent = { url: string; method: string; headers: Record<string, string>; body: unknown };

const KEPT: Uploaded = { key: "inbox/scan.pdf", size: 8, content_type: "application/pdf" };

function server(status: number, body: unknown, sent: Sent[]): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    sent.push({
      url,
      method: init?.method ?? "GET",
      headers: { ...(init?.headers as Record<string, string>) },
      body: init?.body,
    });
    const text = body === "" ? "" : typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text === "" ? null : text, { status });
  }) as typeof fetch;
}

function problem(status: number, kind: string, reason: string, extra: object = {}) {
  return {
    type: `urn:sincpro:problem:${kind}`,
    title: "Refused",
    status,
    instance: "/files/uploads/0b9c",
    kind,
    reason,
    detail: "refused",
    next_step: "fix_request",
    retryable: false,
    trace_id: "t1",
    ...extra,
  };
}

const pdf = () => new Blob(["%PDF-1.7"], { type: "application/pdf" });

/** A platform's `XMLHttpRequest`, driven by the test: `step` sends progress, then answers. */
class FakeXhr {
  static made: FakeXhr[] = [];
  method = "";
  url = "";
  headers: Record<string, string> = {};
  body: unknown;
  status = 0;
  responseText = "";
  aborted = false;
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  constructor() {
    FakeXhr.made.push(this);
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.body = body;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  progress(loaded: number, total: number, computable = true) {
    this.upload.onprogress?.({
      loaded,
      total,
      lengthComputable: computable,
    } as ProgressEvent);
  }
  answer(status: number, body: unknown) {
    this.status = status;
    this.responseText = body === "" ? "" : JSON.stringify(body);
    this.onload?.();
  }
}

const Xhr = FakeXhr as unknown as XhrConstructor;

/** The request the transport has just opened, once it has. */
async function opened(): Promise<FakeXhr> {
  await Promise.resolve();
  const made = FakeXhr.made.at(-1);
  assert.ok(made, "no XMLHttpRequest was opened");
  return made;
}

beforeEach(() => {
  FakeXhr.made = [];
  configureProcess({ logger: { engine: false } });
});

test("a file goes as its own bytes in a PUT to the link the server handed out — never a form, never base64", async () => {
  const sent: Sent[] = [];
  const transport = restTransport({
    base: "https://api.acme.bo/v1",
    headers: { Authorization: "Bearer s1" },
    fetch: server(201, KEPT, sent),
    xmlHttpRequest: null,
  });
  const file = pdf();

  const kept = await uploadTo(transport, "/files/uploads/0b9c", file);

  assert.deepEqual(kept, KEPT);
  assert.equal(sent[0]?.method, "PUT");
  // A link the service hands out is a path from its origin, not from `base`.
  assert.equal(sent[0]?.url, "https://api.acme.bo/files/uploads/0b9c");
  assert.equal(sent[0]?.body, file);
  assert.equal(sent[0]?.headers["Content-Type"], "application/pdf");
  assert.equal(sent[0]?.headers["Authorization"], "Bearer s1");
});

test("a bucket's presigned URL gets none of the service's headers, and its empty answer is null", async () => {
  const sent: Sent[] = [];
  const transport = restTransport({
    base: "https://api.acme.bo/v1",
    headers: { Authorization: "Bearer s1" },
    fetch: server(200, "", sent),
    xmlHttpRequest: null,
  });
  const presigned = "https://bucket.s3.amazonaws.com/inbox/scan.pdf?X-Amz-Signature=abc";

  const kept = await transport.upload!(presigned, pdf(), undefined, {
    headers: { traceparent: "00-1-2-01" },
  });

  assert.equal(kept, null);
  assert.equal(sent[0]?.url, presigned);
  assert.deepEqual(sent[0]?.headers, { "Content-Type": "application/pdf" });
});

test("over fetch, the progress is told once, when every byte has gone", async () => {
  const told: UploadProgress[] = [];
  const transport = restTransport({ fetch: server(201, KEPT, []), xmlHttpRequest: null });

  await uploadTo(transport, "/files/uploads/0b9c", pdf(), undefined, {
    onProgress: (progress) => told.push(progress),
  });

  assert.deepEqual(told, [{ loaded: 8, total: 8 }]);
});

test("over XMLHttpRequest, a screen hears how far the bytes got", async () => {
  const told: UploadProgress[] = [];
  const transport = restTransport({ base: "/v1", xmlHttpRequest: Xhr });
  const file = pdf();

  const kept = uploadTo(transport, "/files/uploads/0b9c", file, undefined, {
    onProgress: (progress) => told.push(progress),
  });
  const request = await opened();
  request.progress(3, 8);
  request.progress(8, 0, false); // a length the platform cannot tell: the file's size
  request.answer(201, KEPT);

  assert.deepEqual(await kept, KEPT);
  assert.deepEqual(told, [
    { loaded: 3, total: 8 },
    { loaded: 8, total: 8 },
  ]);
  assert.equal(request.method, "PUT");
  assert.equal(request.url, "/files/uploads/0b9c");
  assert.equal(request.body, file);
  assert.equal(request.headers["Content-Type"], "application/pdf");
});

test("an upload is cancelled with its signal: the request is aborted and the call fails AbortError", async () => {
  const transport = restTransport({ xmlHttpRequest: Xhr });
  const screen = new AbortController();

  const kept = uploadTo(transport, "/files/uploads/0b9c", pdf(), screen.signal);
  const request = await opened();
  request.progress(2, 8);
  screen.abort();

  await assert.rejects(kept, { name: "AbortError" });
  assert.equal(request.aborted, true);
});

test("an upload asked with a signal already aborted never opens a request", async () => {
  const screen = new AbortController();
  screen.abort();

  await assert.rejects(
    uploadTo(
      restTransport({ xmlHttpRequest: Xhr }),
      "/files/uploads/0b9c",
      pdf(),
      screen.signal,
    ),
    { name: "AbortError" },
  );
  assert.equal(FakeXhr.made.length, 0);
});

test("over fetch, the signal goes with the request", async () => {
  let given: AbortSignal | undefined;
  const transport = restTransport({
    xmlHttpRequest: null,
    fetch: (async (_url: string, init?: RequestInit) => {
      given = init?.signal ?? undefined;
      return new Response(JSON.stringify(KEPT), { status: 201 });
    }) as typeof fetch,
  });
  const screen = new AbortController();

  await uploadTo(transport, "/files/uploads/0b9c", pdf(), screen.signal);

  assert.equal(given, screen.signal);
});

test("a refused file says why by its reason, and what it allows is read from the problem, never written in a screen", async () => {
  const refusals = [
    [413, problem(413, "invalid", "FILE_TOO_LARGE", { max_bytes: 5_000_000 })],
    [
      422,
      problem(422, "invalid", "FILE_TYPE_NOT_ALLOWED", {
        allowed: ["application/pdf", "image/png"],
        found: "image/gif",
      }),
    ],
    [422, problem(422, "invalid", "FILE_EMPTY")],
    [410, problem(410, "permission_denied", "PUBLICATION_EXPIRED")],
    [410, problem(410, "permission_denied", "PUBLICATION_USED_UP")],
    [403, problem(403, "permission_denied", "PUBLICATION_FORGED")],
    [404, problem(404, "not_found", "PUBLICATION_UNKNOWN")],
  ] as const;

  const seen: unknown[] = [];
  for (const [status, body] of refusals) {
    const transport = restTransport({
      fetch: server(status, body, []),
      xmlHttpRequest: null,
    });
    const error = await uploadTo(transport, "/files/uploads/0b9c", pdf()).catch(
      (failed: unknown) => failed,
    );
    assert.ok(error instanceof TransportError);
    seen.push([error.status, error.problem?.kind, error.problem?.reason]);
    if (body.reason === "FILE_TOO_LARGE")
      assert.equal(error.problem?.extensions["max_bytes"], 5_000_000);
    if (body.reason === "FILE_TYPE_NOT_ALLOWED") {
      assert.deepEqual(error.problem?.extensions["allowed"], [
        "application/pdf",
        "image/png",
      ]);
      assert.equal(error.problem?.extensions["found"], "image/gif");
    }
  }
  assert.deepEqual(seen, [
    [413, "invalid", "FILE_TOO_LARGE"],
    [422, "invalid", "FILE_TYPE_NOT_ALLOWED"],
    [422, "invalid", "FILE_EMPTY"],
    [410, "permission_denied", "PUBLICATION_EXPIRED"],
    [410, "permission_denied", "PUBLICATION_USED_UP"],
    [403, "permission_denied", "PUBLICATION_FORGED"],
    [404, "not_found", "PUBLICATION_UNKNOWN"],
  ]);
});

test("over XMLHttpRequest, a refusal is the same problem, and no answer is a TransportError with no status", async () => {
  const transport = restTransport({ xmlHttpRequest: Xhr });

  const refused = uploadTo(transport, "/files/uploads/0b9c", pdf());
  (await opened()).answer(413, problem(413, "invalid", "FILE_TOO_LARGE", { max_bytes: 10 }));
  const error = await refused.catch((failed: unknown) => failed);
  assert.ok(error instanceof TransportError);
  assert.equal(error.problem?.reason, "FILE_TOO_LARGE");
  assert.equal(error.problem?.extensions["max_bytes"], 10);

  const lost = uploadTo(transport, "/files/uploads/0b9c", pdf());
  (await opened()).onerror?.();
  await assert.rejects(lost, (failed: unknown) => {
    assert.ok(failed instanceof TransportError);
    assert.equal(failed.status, null);
    return true;
  });
});

test("a transport with no upload says so by name", async () => {
  await assert.rejects(
    uploadTo(memoryTransport({}), "/files/uploads/0b9c", pdf()),
    /has no upload\(\)/,
  );
});

test("an upload request aborted with no signal of the caller's also fails AbortError", async () => {
  const kept = uploadTo(restTransport({ xmlHttpRequest: Xhr }), "/files/uploads/0b9c", pdf());
  (await opened()).abort();

  await assert.rejects(kept, { name: "AbortError" });
});

test("the memory server keeps an upload as the service would: its answer, its progress, its refusal", async () => {
  const received: [string, number][] = [];
  const told: UploadProgress[] = [];
  const transport = memoryTransport(
    {},
    {
      upload: (link, file) => {
        received.push([link, file.size]);
        if (link.endsWith("/old"))
          throw new TransportError(
            link,
            410,
            readProblem(problem(410, "permission_denied", "PUBLICATION_EXPIRED")),
          );
        return KEPT;
      },
    },
  );

  const kept = await uploadTo(transport, "/files/uploads/0b9c", pdf(), undefined, {
    onProgress: (progress) => told.push(progress),
  });
  const expired = await uploadTo(transport, "/files/uploads/old", pdf()).catch(
    (failed: unknown) => failed,
  );

  assert.deepEqual(kept, KEPT);
  assert.deepEqual(told, [{ loaded: 8, total: 8 }]);
  assert.deepEqual(received, [
    ["/files/uploads/0b9c", 8],
    ["/files/uploads/old", 8],
  ]);
  assert.ok(expired instanceof TransportError);
  assert.equal(expired.problem?.reason, "PUBLICATION_EXPIRED");
});

test("the memory server's upload is cancelled with its signal, before it keeps anything", async () => {
  let kept = 0;
  const transport = memoryTransport(
    {},
    {
      latency: 50,
      upload: () => {
        kept += 1;
        return KEPT;
      },
    },
  );
  const screen = new AbortController();

  const sending = uploadTo(transport, "/files/uploads/0b9c", pdf(), screen.signal);
  screen.abort();

  await assert.rejects(sending, { name: "AbortError" });
  assert.equal(kept, 0);
});

class CommandAttachProof extends Command<Uploaded | null> {
  constructor(
    readonly link: string,
    readonly file: Blob,
  ) {
    super();
  }
}

class AttachProof extends Feature<CommandAttachProof, Uploaded | null> {
  declare readonly transport: Transport;
  execute(dto: CommandAttachProof): Promise<Uploaded | null> {
    return uploadTo(this.transport, dto.link, dto.file);
  }
}

function payments(transport: Transport) {
  const paymentsBoundedContext = new BoundedContext<{ transport: Transport }>("payments");
  paymentsBoundedContext.addDependency("transport", transport);
  paymentsBoundedContext.feature(CommandAttachProof)(AttachProof);
  return paymentsBoundedContext;
}

test("a use case's upload carries its trace and is cancelled with its run", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer, logger: { engine: false } });
  const paymentsBoundedContext = payments(restTransport({ xmlHttpRequest: Xhr }));

  const done = paymentsBoundedContext.execute(
    new CommandAttachProof("/files/uploads/0b9c", pdf()),
  );
  const first = await opened();
  first.answer(201, KEPT);
  assert.deepEqual(await done, KEPT);
  const [span] = tracer.spans;
  assert.equal(first.headers["traceparent"], `00-${span?.traceId}-${span?.spanId}-01`);

  const screen = new AbortController();
  const cancelled = paymentsBoundedContext.execute(
    new CommandAttachProof("/files/uploads/0b9d", pdf()),
    { signal: screen.signal },
  );
  const second = await opened();
  screen.abort();
  await assert.rejects(cancelled, { name: "AbortError" });
  assert.equal(second.aborted, true);
});

test("a screen's upload is a use case of `screens`, its route without the id; a guarded transport keeps it", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer, logger: { engine: false } });
  const sent: Sent[] = [];
  const raw = restTransport({ fetch: server(201, KEPT, sent), xmlHttpRequest: null });
  const screens = guardedTransport(screensTransport(raw), new CircuitBreaker("files"));

  assert.deepEqual(await uploadTo(screens, "/files/uploads/0b9c", pdf()), KEPT);

  const [span] = tracer.spans;
  assert.equal(span?.name, "screens/EntityUpload");
  assert.equal(span?.attributes["http.method"], "PUT");
  assert.equal(span?.attributes["http.route"], "/files/uploads/{id}");
  assert.equal(sent[0]?.headers["traceparent"], `00-${span?.traceId}-${span?.spanId}-01`);
});

test("a Command's bytes still travel as JSON, tagged $bytes — the upload path changes nothing else", async () => {
  const sent: Sent[] = [];
  const transport = restTransport({ fetch: server(200, {}, sent), document: null });

  await transport.send("POST", "/v1/scans", valuesOf({ raw: new Uint8Array([104, 105]) }));

  assert.equal(sent[0]?.headers["Content-Type"], "application/json");
  assert.equal(sent[0]?.body, JSON.stringify({ raw: { $bytes: "aGk=" } }));
});
