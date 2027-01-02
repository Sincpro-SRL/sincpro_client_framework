import assert from "node:assert/strict";

import {
  CircuitOpen,
  memoryTransport,
  operation,
  type OperationTransport,
  restOperations,
  restTransport,
  TransportError,
} from "@sincpro/client-framework";
import {
  cachedOperations,
  explain,
  FileNotSent,
  installClientCopy,
  SPANISH_CLIENT_COPY,
  WordedError,
} from "@sincpro/client-framework/records";
import { test } from "vitest";

installClientCopy(SPANISH_CLIENT_COPY);

type Call = { url: string; headers: Record<string, string> };

function server(status: number, body: unknown, calls: Call[]): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
}

test("a refusal is headed in the client's words by its kind, and says what the server said happened", async () => {
  const problem = {
    type: "about:blank",
    // The server's title is one per kind, in English until the language travels at the edge.
    title: "Permission denied",
    status: 403,
    kind: "permission_denied",
    reason: "MISSING_PERMISSION",
    detail: "Ese pago es de otro colegiado.",
    next_step: "ask_for_access",
    guidance: "Ask an administrator for access.",
    retryable: false,
  };
  const transport = restTransport({ fetch: server(403, problem, []) });
  await assert.rejects(transport.list("/projects", {}), (error: unknown) => {
    assert.ok(error instanceof TransportError);
    assert.equal(error.problem?.kind, "permission_denied");
    const told = explain(error);
    assert.equal(told.heading, "No tenés acceso");
    // What happened is the server's; what to do next is the copy's for this kind.
    assert.equal(
      told.sentence,
      "Ese pago es de otro colegiado. Pedí acceso a quien lo administra.",
    );
    assert.equal(told.retryable, false);
    return true;
  });
});

test("a refusal of who is calling reads in the client's words whole — on a sign-in form too", async () => {
  // A wrong password on a sign-in form: a 401, with the server's default guidance in English.
  const problem = {
    type: "about:blank",
    title: "Unauthenticated",
    status: 401,
    kind: "unauthenticated",
    reason: "BAD_CREDENTIALS",
    next_step: "authenticate",
    detail: "Usuario o contraseña incorrectos.",
    guidance:
      "Who is calling is not known: authenticate, or renew the credential, and send it again.",
    retryable: false,
  };
  const transport = restTransport({ fetch: server(401, problem, []) });
  await assert.rejects(transport.send("POST", "/sesiones", {}), (error: unknown) => {
    const told = explain(error);
    // Not «sign in again»: on a sign-in form nobody was signed in.
    assert.equal(told.heading, "No pudimos identificarte");
    assert.equal(
      told.sentence,
      "Usuario o contraseña incorrectos. Si la sesión venció, hay que iniciarla de nuevo.",
    );
    return true;
  });
});

test("a refusal only the use case knows how to fix keeps the server's guidance", async () => {
  const problem = {
    type: "about:blank",
    title: "Refused",
    status: 422,
    kind: "domain",
    reason: "ALREADY_SENT",
    next_step: "fix_input",
    detail: "Ese comprobante ya fue enviado antes.",
    guidance: "Revisá el historial del pago.",
    retryable: false,
  };
  const transport = restTransport({ fetch: server(422, problem, []) });
  await assert.rejects(transport.list("/pagos", {}), (error: unknown) => {
    const told = explain(error);
    assert.equal(told.heading, "La operación fue rechazada");
    assert.equal(
      told.sentence,
      "Ese comprobante ya fue enviado antes. Revisá el historial del pago.",
    );
    return true;
  });
});

test("what the framework tells the program that asked is not told to a person", async () => {
  const problem = {
    type: "about:blank",
    title: "Refused",
    status: 422,
    kind: "domain",
    reason: "MORE_THAN_OWED",
    next_step: "do_not_retry",
    detail: "El pago es más de lo que se debe.",
    // sincpro_framework's own, when the use case says nothing of what to do.
    guidance:
      "Una regla del negocio rechazó la solicitud: muestra la respuesta; la misma solicitud se rechaza de la misma forma.",
    retryable: false,
  };
  const transport = restTransport({ fetch: server(422, problem, []) });
  await assert.rejects(transport.list("/pagos", {}), (error: unknown) => {
    assert.equal(explain(error).sentence, "El pago es más de lo que se debe.");
    return true;
  });
});

test("an answer that is not a problem still says its status", async () => {
  const transport = restTransport({ fetch: server(502, "<html>bad gateway</html>", []) });
  await assert.rejects(transport.list("/projects", {}), (error: unknown) => {
    assert.equal(explain(error).heading, "El servidor respondió 502");
    return true;
  });
});

test("a server that broke is told in plain words, without the address that was asked", async () => {
  const transport = restTransport({ fetch: server(500, "Internal Server Error", []) });
  await assert.rejects(
    transport.list("/invoices", { pagination: { limit: 40 } }),
    (error: unknown) => {
      assert.match((error as Error).message, /^500 at \/invoices/);
      assert.deepEqual(explain(error), {
        heading: "El servidor respondió 500",
        sentence: "Algo falló en el servidor. Si vuelve a pasar, avisá a soporte.",
        retryable: true,
      });
      return true;
    },
  );
});

test("an adapter's own words about a status are kept", () => {
  const error = new TransportError(
    "/invoices",
    503,
    null,
    "Impuestos está en mantenimiento.",
  );
  assert.equal(explain(error).sentence, "Impuestos está en mantenimiento.");
});

/** A Query of the contract, over REST. */
const query = (identity: string, path: string, entities: string[]) =>
  operation({
    identity,
    role: entities.length === 0 ? "query" : "search",
    query: true,
    entities,
    targets: {},
    rest: { method: "GET", path },
  });

test("the cache passes a read of the context's own through, and keeps nothing of it", async () => {
  let asked = 0;
  const answering = memoryTransport({}, { read: (route) => ({ route, asked: ++asked }) });
  const cached = cachedOperations(restOperations(answering));
  const me = query("auth.QueryMe", "/me", []);
  assert.deepEqual(await cached.call(me, {}), { route: "/me", asked: 1 });
  assert.deepEqual(await cached.call(me, {}), { route: "/me", asked: 2 });
});

test("the cache hands a call's own headers to the operations under it, and keeps by the question", async () => {
  const seen: (Record<string, string> | undefined)[] = [];
  const under: OperationTransport = {
    call: async (_operation, _input, options) => {
      seen.push(options?.headers as Record<string, string> | undefined);
      return { records: [] } as never;
    },
  };
  const cached = cachedOperations(under);
  const projects = query("forge.QueryListProjects", "/projects", ["Project"]);
  await cached.call(projects, {}, { headers: { traceparent: "00-a-b-01" } });
  await cached.call(projects, {}, { headers: { traceparent: "00-c-d-01" } });
  assert.deepEqual(seen, [{ traceparent: "00-a-b-01" }]);
});

test("whether to retry is client-framework's reading: a 404 without a Problem is not, a 502 is", async () => {
  const missing = restTransport({ fetch: server(404, "<html>not here</html>", []) });
  await assert.rejects(missing.list("/projects", {}), (error: unknown) => {
    assert.equal(explain(error).heading, "El servidor respondió 404");
    assert.equal(explain(error).retryable, false);
    return true;
  });
  const down = restTransport({ fetch: server(502, "<html>bad gateway</html>", []) });
  await assert.rejects(down.list("/projects", {}), (error: unknown) => {
    assert.equal(explain(error).retryable, true);
    return true;
  });
});

test("an error that declares its kind is headed by it — a circuit open is not «could not reach»", () => {
  const open = new CircuitOpen("billing", 30);
  const said = explain(open);

  assert.equal(said.heading, SPANISH_CLIENT_COPY.failure.kind.unavailable);
  assert.notEqual(said.heading, SPANISH_CLIENT_COPY.failure.unreachable);
  assert.equal(said.retryable, true);
  assert.doesNotMatch(said.sentence, /circuit billing/);
});

test("a program's own request with no network is «could not reach the server», in any engine", () => {
  for (const words of [
    "Failed to fetch",
    "NetworkError when attempting to fetch resource.",
    "Load failed",
    "fetch failed",
    "Network request failed",
  ]) {
    const said = explain(new TypeError(words));
    assert.equal(said.heading, SPANISH_CLIENT_COPY.failure.unreachable, words);
    assert.equal(said.retryable, true);
  }
});

test("a use case that refused with no server speaks of none: it could not be done, and why", () => {
  const said = explain(new Error("El mes de enero está cerrado."));
  assert.equal(said.heading, "No se pudo hacer");
  assert.equal(said.sentence, "El mes de enero está cerrado.");
  assert.equal(said.retryable, true);
});

test("an error already in words for a person is said in them, under its own heading", () => {
  const { notStored } = SPANISH_CLIENT_COPY.upload;
  const said = explain(new FileNotSent(["fotos"]));
  assert.equal(said.heading, notStored.heading);
  assert.equal(said.sentence, notStored.sentence);
  assert.equal(said.retryable, false);

  // An application's own.
  class CashIsClosed extends WordedError {
    readonly heading = "La caja está cerrada";
  }
  assert.deepEqual(explain(new CashIsClosed("Ábrela antes de cobrar.")), {
    heading: "La caja está cerrada",
    sentence: "Ábrela antes de cobrar.",
    retryable: false,
  });
});

test("a file the service did not take is said in the client's words, never in its English and its bytes", () => {
  const notTaken = (status: number, kind: string, reason: string, extensions = {}) =>
    explain(
      new TransportError("/api/files/uploads/0b9c", status, {
        type: "about:blank",
        title: "The request is not valid",
        status,
        kind,
        reason,
        detail: "a file is taken up to 5242880 bytes",
        retryable: false,
        extensions,
      } as never),
    );
  assert.deepEqual(
    notTaken(413, "invalid", "FILE_TOO_LARGE", { max_bytes: 5 * 1024 * 1024 }),
    {
      heading: "Hay algo que corregir",
      sentence: "El archivo pesa más de 5 MB.",
      retryable: false,
    },
  );
  // The link it was sent to ended: nobody lost a permission.
  assert.deepEqual(notTaken(410, "permission_denied", "PUBLICATION_EXPIRED"), {
    heading: "Hay algo que corregir",
    sentence: "La subida tardó demasiado. Elegí el archivo de nuevo.",
    retryable: false,
  });
});
