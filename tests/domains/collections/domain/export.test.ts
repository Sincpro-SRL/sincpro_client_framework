import assert from "node:assert/strict";

import { defineMeta, field } from "@sincpro/client-framework";
import { csvOf, decimalOf, exportColumnsOf } from "@sincpro/client-framework/collections";
import { installClientCopy, SPANISH_CLIENT_COPY } from "@sincpro/client-framework/fields";
import { installTimeZone } from "@sincpro/client-framework/values";
import { afterEach, test } from "vitest";

installClientCopy(SPANISH_CLIENT_COPY);

/** In front of every export: a spreadsheet reads it as UTF-8. */
const BOM = String.fromCharCode(0xfeff);

const factura = defineMeta({
  aggregate: "Factura",
  identity: "number",
  fields: {
    number: field.text({ label: "Número" }),
    cliente: field.text({ label: "Cliente" }),
    total: field.number({ label: "Total" }),
    pagada: field.boolean({ label: "Pagada" }),
  },
});

const LINEAS = [
  JSON.stringify({ number: "F-1", cliente: "Globex Bolivia", total: 1150.5, pagada: true }),
  "",
  JSON.stringify({ number: "F-2", cliente: 'La "Casa"; S.R.L.', total: 20, pagada: false }),
];

test("an export reads as a spreadsheet of the region: the model's words, «;» and a decimal comma", () => {
  const csv = csvOf(LINEAS, exportColumnsOf(factura, "es"), "es-BO");
  assert.equal(
    csv,
    `${BOM}Número;Cliente;Total;Pagada\n` +
      "F-1;Globex Bolivia;1150,5;sí\n" +
      // A cell with the separator or a quote is quoted, its quotes doubled.
      'F-2;"La ""Casa""; S.R.L.";20;no\n',
  );
});

test("where the region writes a decimal point, cells are separated by commas", () => {
  assert.equal(decimalOf("en-US"), ".");
  assert.equal(decimalOf("es-BO"), ",");
  const csv = csvOf(LINEAS.slice(0, 1), exportColumnsOf(factura, "en"), "en-US");
  assert.equal(csv.split("\n")[1], "F-1,Globex Bolivia,1150.5,sí");
});

test("a column may be a field of a value the record embeds, by its path", () => {
  const pago = JSON.stringify({ number: "F-1", recibo: { numero: "0042", total: 20.5 } });
  const csv = csvOf(
    [pago],
    [
      { field: "number", label: "Número" },
      { field: "recibo.numero", label: "Recibo" },
      { field: "recibo.total", label: "Total" },
    ],
    "es-BO",
  );
  assert.equal(csv, `${BOM}Número;Recibo;Total\nF-1;0042;20,5\n`);
});

afterEach(() => installTimeZone(undefined));

const moneyMeta = defineMeta({
  aggregate: "Money",
  identity: "",
  fields: {
    amount: field.number({ exact: true }),
    currency: field.text({ label: "Moneda" }),
  },
});

/** One record of `fields`, exported in `region`: its cells. */
const cellsOf = (
  fields: Parameters<typeof defineMeta>[0]["fields"],
  record: Record<string, unknown>,
  region: string,
) => {
  const meta = defineMeta({ aggregate: "Venta", identity: "id", fields });
  const csv = csvOf([JSON.stringify(record)], exportColumnsOf(meta, "es"), region);
  const [heads = "", cells = ""] = csv.slice(1).split("\n");
  return { heads, cells };
};

test("a decimal travels as text and is written as the region writes a number", () => {
  const fields = {
    id: field.text(),
    peso: field.number({ exact: true }),
    total: field.number({ exact: true }),
  };
  const venta = { id: "V-1", peso: "1.250", total: "-1150.50" };
  // As it came, «1.250» is one thousand two hundred and fifty in a spreadsheet of Bolivia.
  assert.equal(cellsOf(fields, venta, "es-BO").cells, "V-1;1,250;-1150,50");
  assert.equal(cellsOf(fields, venta, "en-US").cells, "V-1,1.250,-1150.50");
});

test("an instant is of the business's day, not of the server's", () => {
  installTimeZone("America/La_Paz");
  const { cells } = cellsOf(
    { id: field.text(), vendida: field.datetime(), vence: field.date() },
    { id: "V-1", vendida: "2026-12-01T01:15:00Z", vence: "2026-12-31" },
    "es-BO",
  );
  assert.equal(cells, "V-1;2026-11-30 21:15;2026-12-31");
});

test("a money is a number to add up, and its currency beside it", () => {
  const { heads, cells } = cellsOf(
    { id: field.text(), precio: field.embedded(moneyMeta, { label: "Precio" }) },
    { id: "V-1", precio: { amount: "20.5", currency: "BOB" } },
    "es-BO",
  );
  assert.deepEqual([heads, cells], ["id;Precio;Precio · Moneda", "V-1;20,5;BOB"]);
});

test("a value reads in the words of the screen: a choice, a file, several words", () => {
  const { cells } = cellsOf(
    {
      id: field.text(),
      estado: field.choice(["paid"], { labels: { paid: { es: "Pagada" } } }),
      etiquetas: field.tags(),
    },
    { id: "V-1", estado: "paid", etiquetas: ["norte", "crédito"] },
    "es-BO",
  );
  assert.equal(cells, "V-1;Pagada;norte, crédito");
});

test("what a person typed is never run as a formula", () => {
  const cellOf = (cliente: string) =>
    cellsOf({ id: field.text(), cliente: field.text() }, { id: "V", cliente }, "es-BO").cells;
  assert.equal(cellOf("=1+1"), "V;'=1+1");
  assert.equal(cellOf("@SUM(A1:A9)"), "V;'@SUM(A1:A9)");
  assert.equal(cellOf("+cmd|' /C calc'!A0"), "V;'+cmd|' /C calc'!A0");
  assert.equal(cellOf('=HYPERLINK("http://x";"y")'), `V;"'=HYPERLINK(""http://x"";""y"")"`);
  // A phone and a negative number are what they look like.
  assert.equal(cellOf("+591 700 12345"), "V;+591 700 12345");
  assert.equal(cellOf("-5"), "V;-5");
});
