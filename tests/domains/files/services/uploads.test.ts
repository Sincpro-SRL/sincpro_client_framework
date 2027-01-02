import assert from "node:assert/strict";

import { memoryTransport, TransportError } from "@sincpro/client-framework";
import {
  ENGLISH_CLIENT_COPY,
  installClientCopy,
  SPANISH_CLIENT_COPY,
} from "@sincpro/client-framework/fields";
import {
  isWorthSendingAgain,
  sendFile,
  uploadRefusalOf,
  type Uploads,
} from "@sincpro/client-framework/files";
import { afterEach, test } from "vitest";

afterEach(() => installClientCopy(ENGLISH_CLIENT_COPY));

function refused(reason: string, extensions: Record<string, unknown> = {}) {
  return new TransportError("/files/uploads/u1", 422, {
    kind: "invalid",
    reason,
    next_step: "fix_request",
    retryable: false,
    errors: [],
    extensions,
  });
}

test("a file goes to the link the application's Command answered, for the field it is for", async () => {
  const asked: unknown[] = [];
  const kept: string[] = [];
  const uploads: Uploads = {
    publish: async (file, about) => {
      asked.push({ name: file.name, ...about });
      return { link: "/files/uploads/u1", value: "u1" };
    },
  };
  const transport = memoryTransport(
    {},
    { upload: (link) => (kept.push(link), { key: "k", size: 3, content_type: "image/png" }) },
  );
  const progress: number[] = [];
  const published = await sendFile(
    transport,
    uploads,
    new File(["png"], "foto.png", { type: "image/png" }),
    { entity: "Organo", id: "o1", field: "foto" },
    { signal: new AbortController().signal, onProgress: (one) => progress.push(one) },
  );
  assert.deepEqual(asked, [{ name: "foto.png", entity: "Organo", id: "o1", field: "foto" }]);
  assert.deepEqual(kept, ["/files/uploads/u1"]);
  assert.equal(published.value, "u1");
  assert.equal(progress.at(-1), 1);
});

test("why a file was not taken is said by the backend's reason, with what it disclosed", () => {
  installClientCopy(SPANISH_CLIENT_COPY);
  assert.equal(
    uploadRefusalOf(refused("FILE_TOO_LARGE", { max_bytes: 5 * 1024 * 1024 })),
    "El archivo pesa más de 5 MB.",
  );
  assert.equal(
    uploadRefusalOf(
      refused("FILE_TYPE_NOT_ALLOWED", {
        allowed: [
          "application/pdf",
          "image/jpeg",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ],
      }),
    ),
    "Este tipo de archivo no se acepta (se acepta PDF, JPEG, Excel (.xlsx)).",
  );
  assert.equal(uploadRefusalOf(refused("FILE_EMPTY")), "El archivo está vacío.");
  assert.equal(
    uploadRefusalOf(refused("PUBLICATION_EXPIRED")),
    "La subida tardó demasiado. Elegí el archivo de nuevo.",
  );
  assert.equal(uploadRefusalOf(new Error("network")), "No se pudo enviar el archivo.");
});

test("a copy table written before uploads existed still says why, in English", () => {
  const { upload: _, ...older } = SPANISH_CLIENT_COPY;
  installClientCopy(older);
  assert.equal(uploadRefusalOf(refused("FILE_EMPTY")), "The file is empty.");
});

test("the same file is sent again when nobody refused it, and only then", () => {
  installClientCopy(SPANISH_CLIENT_COPY);
  const link = "/files/uploads/u1";
  assert.equal(isWorthSendingAgain(new TransportError(link, null, null)), true);
  assert.equal(isWorthSendingAgain(new TypeError("Failed to fetch")), true);
  assert.equal(isWorthSendingAgain(refused("PUBLICATION_EXPIRED")), true);
  assert.equal(isWorthSendingAgain(refused("FILE_TOO_LARGE")), false);
  // A proxy's own limit, with no problem to read.
  assert.equal(isWorthSendingAgain(new TransportError(link, 413, null)), false);
  const closed = new TransportError(link, 403, {
    kind: "permission_denied",
    reason: "YEAR_CLOSED",
    detail: "La gestión está cerrada.",
    next_step: "fix_request",
    retryable: false,
    errors: [],
    extensions: {},
  });
  assert.equal(isWorthSendingAgain(closed), false);
  assert.equal(uploadRefusalOf(closed), "La gestión está cerrada.");
});
