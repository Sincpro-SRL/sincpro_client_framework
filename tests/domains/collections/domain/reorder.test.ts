import assert from "node:assert/strict";

import { movesFor, placed, reorderingOf } from "@sincpro/client-framework/collections";
import type { Meta } from "@sincpro/criteria";
import { test } from "vitest";

/** A model whose `orden` is the position by hand (`widget: "handle"`), ordered by it. */
const conAsa = (default_order: string) =>
  ({
    fields: {
      id: { type: "string" },
      album_id: { type: "string" },
      orden: { type: "integer", widget: "handle" },
      anio: { type: "integer" },
    },
    default_order,
  }) as unknown as Meta;

type Hito = { id: string; album_id?: string; orden: number };
const keyOf = (row: Hito) => row.id;
const fila = (id: string, orden: number, album_id = "A"): Hito => ({ id, album_id, orden });

test("no grip without a handle field, nor when the order is not by it ascending", () => {
  const sinAsa = { fields: { orden: { type: "integer" } }, default_order: "orden" };
  assert.equal(reorderingOf(sinAsa as unknown as Meta, []), undefined);
  assert.equal(reorderingOf(conAsa("anio"), []), undefined);
  assert.equal(reorderingOf(conAsa("-orden"), []), undefined);
  // Sorted by another column on screen: the order shown is not the one being changed.
  assert.equal(reorderingOf(conAsa("orden"), [{ field: "anio" }]), undefined);
});

test("the model's own order gives the grip, and the sorts before the handle are the group", () => {
  assert.deepEqual(reorderingOf(conAsa("orden,anio"), []), { handle: "orden", group: [] });
  assert.deepEqual(reorderingOf(conAsa("album_id,orden"), []), {
    handle: "orden",
    group: ["album_id"],
  });
  assert.deepEqual(reorderingOf(conAsa("anio"), [{ field: "orden" }]), {
    handle: "orden",
    group: [],
  });
});

const todo = { handle: "orden", group: [] };
const filas = [fila("a", 1000), fila("b", 2000), fila("c", 3000)];

test("a drop between two rows takes the halfway: one write of one record", () => {
  assert.deepEqual(movesFor(filas, keyOf, todo, "c", "b"), [{ id: "c", value: 1500 }]);
});

test("to the top a gap above the first; to the end a gap past the last", () => {
  assert.deepEqual(movesFor(filas, keyOf, todo, "c", "a"), [{ id: "c", value: 0 }]);
  assert.deepEqual(movesFor(filas, keyOf, todo, "a", null), [{ id: "a", value: 4000 }]);
});

test("without room — a set never ordered, all 0 — the group is respaced in its new order", () => {
  const ceros = [fila("a", 0), fila("b", 0), fila("c", 0)];
  assert.deepEqual(movesFor(ceros, keyOf, todo, "c", "b"), [
    { id: "a", value: 1000 },
    { id: "c", value: 2000 },
    { id: "b", value: 3000 },
  ]);
});

test("a row only lands among its group; across it, it is elsewhere", () => {
  const porAlbum = { handle: "orden", group: ["album_id"] };
  const fotos = [fila("a1", 1000, "A"), fila("a2", 2000, "A"), fila("b1", 1000, "B")];
  // In front of B's first photo is the end of album A.
  assert.deepEqual(movesFor(fotos, keyOf, porAlbum, "a1", "b1"), [{ id: "a1", value: 3000 }]);
  assert.equal(movesFor(fotos, keyOf, porAlbum, "b1", "a1"), "elsewhere");
});

test("the position and the group may live inside a value the record embeds", () => {
  const cajas = [
    { id: "a", lugar: { pasillo: "1" }, orden: 1000 },
    { id: "b", lugar: { pasillo: "1" }, orden: 2000 },
    { id: "c", lugar: { pasillo: "2" }, orden: 1000 },
  ];
  const porPasillo = { handle: "orden", group: ["lugar.pasillo"] };
  // «c» stands in another aisle: between it and the end there is no place of «a»'s.
  assert.equal(
    movesFor(cajas, (one) => one.id, porPasillo, "a", null),
    "elsewhere",
  );
  assert.deepEqual(
    movesFor(cajas, (one) => one.id, porPasillo, "a", "c"),
    [{ id: "a", value: 3000 }],
  );
});

test("a drop where it already is writes nothing, and the screen shows the new order at once", () => {
  assert.deepEqual(movesFor(filas, keyOf, todo, "b", "b"), []);
  assert.deepEqual(placed(filas, keyOf, "c", "a").map(keyOf), ["c", "a", "b"]);
});
