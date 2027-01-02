import assert from "node:assert/strict";

import { defineMeta, field, textOf } from "@sincpro/client-framework";
import { summaryOf } from "@sincpro/client-framework/records";
import { test } from "vitest";

import {
  contactoMeta,
  CONTACTOS,
  contactos,
  notaMeta,
  NOTAS,
  productoMeta,
  PRODUCTOS,
  productos,
} from "../../../support/screens/contactos";
import { facturaMeta, FACTURAS } from "../../../support/screens/ventas";

const [andina, maria] = CONTACTOS as [(typeof CONTACTOS)[0], (typeof CONTACTOS)[0]];

test("a record that has every part under its conventional name says all of them", () => {
  const summary = summaryOf(contactoMeta, andina, {
    fields: contactos.summary,
    locale: "es",
  });
  assert.equal(summary.id, "P-001");
  assert.equal(summary.name, "Distribuidora Andina S.R.L.");
  assert.equal(summary.description, andina.description);
  // A choice reads as the word the model gives it, never its value.
  assert.equal(summary.state, "Activo");
  assert.equal(summary.type, "Empresa");
  assert.equal(summary.image, andina.image);
  assert.equal(summary.person, true);
  assert.deepEqual(summary.updated, {
    at: textOf(contactoMeta, "updated_at", andina.updated_at, "es"),
    by: "Luis Pérez",
  });
});

test("what a record does not have is null, so nothing is drawn for it", () => {
  const summary = summaryOf(contactoMeta, maria, { locale: "es" });
  assert.equal(summary.description, null);
  assert.equal(summary.image, null);
  assert.deepEqual(summary.updated, { at: null, by: null });
  assert.equal(summary.created.by, "Ana Rojas");
});

test("an entity names its own fields when they are not the conventional ones", () => {
  const [cemento] = PRODUCTOS;
  const summary = summaryOf(productoMeta, cemento!, {
    fields: productos.summary,
    locale: "es",
  });
  assert.equal(summary.id, "CEM-50", "the identity the model declares");
  assert.equal(summary.name, "Cemento 50 kg", "the display the model declares");
  assert.equal(summary.state, "Agotado");
  assert.equal(summary.description, "Vuelve a llegar el lunes.");
  assert.equal(summary.image, cemento!.picture);
  assert.equal(summary.person, false);
});

test("a record with only a name is only its name", () => {
  const summary = summaryOf(notaMeta, NOTAS[0]!);
  assert.deepEqual(summary, {
    id: "N-001",
    name: "Llamar el martes",
    description: null,
    state: null,
    type: null,
    image: null,
    person: false,
    created: { at: null, by: null },
    updated: { at: null, by: null },
  });
});

test("a field the model does not declare is not guessed from the record", () => {
  // The invoice row carries no `status`, and its model has `state` — a choice with words.
  const summary = summaryOf(facturaMeta, FACTURAS[2]!, { locale: "es" });
  assert.equal(summary.name, "F-2026-0003");
  assert.equal(summary.state, "Pagada");
  assert.equal(
    summary.created.at,
    textOf(facturaMeta, "created_at", FACTURAS[2]!.created_at, "es"),
  );
  assert.equal(summary.updated.at, null, "the model has no updated_at");
});

test("without a model, the record's own keys are read", () => {
  const summary = summaryOf(null, { id: "x-1", name: "Algo", status: "abierto" });
  assert.equal(summary.name, "Algo");
  assert.equal(summary.state, "abierto");
});

test("a record whose display is empty is called by its identity", () => {
  assert.equal(summaryOf(notaMeta, { id: "N-9", name: "" }).name, "N-9");
});

test("a photo kept as a stored picture is seen by its small rendition", () => {
  const meta = { ...contactoMeta };
  const stored = {
    key: "fotos/p1.jpg",
    name: "Ana.jpg",
    content_type: "image/jpeg",
    size: 9,
    url: "/files/original",
    renditions: [
      {
        name: "thumb",
        key: "k",
        content_type: "image/webp",
        size: 1,
        width: 320,
        height: 320,
        url: "/files/thumb",
      },
    ],
  };
  assert.equal(
    summaryOf(meta, { id: "P-1", name: "Ana", image: stored }).image,
    "/files/thumb",
  );
  assert.equal(
    summaryOf(meta, { id: "P-1", name: "Ana", image: { ...stored, renditions: [] } }).image,
    "/files/original",
  );
});

test("an entity's parts may live inside a value the record embeds, named by their path", () => {
  const meta = defineMeta({
    aggregate: "Pago",
    identity: "id",
    fields: {
      id: field.text(),
      recibo: field.embedded(
        defineMeta({
          aggregate: "Recibo",
          identity: "",
          fields: {
            numero: field.text(),
            estado: field.choice(["ok", "no"], {
              labels: { ok: { es: "Conciliado" }, no: { es: "Observado" } },
            }),
            foto: field.text(),
          },
        }),
      ),
    },
  });
  const pago = { id: "P-1", recibo: { numero: "0042", estado: "no", foto: "/files/r.jpg" } };
  const summary = summaryOf({ ...meta, display: "recibo.numero" }, pago, {
    fields: { state: "recibo.estado", image: "recibo.foto" },
    locale: "es",
  });
  assert.deepEqual(
    [summary.name, summary.state, summary.image],
    ["0042", "Observado", "/files/r.jpg"],
  );
});
