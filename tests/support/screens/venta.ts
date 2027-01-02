import { defineMeta, field, TransportError } from "@sincpro/client-framework";
import type { MemoryTable, Method } from "@sincpro/client-framework/server";
import type { AnyRecord } from "@sincpro/criteria";

import { restEntity } from "./entidad";

/**
 * Three processes of three bounded contexts that one person follows as one: `comercial` keeps the
 * sale, `facturacion` its invoice and `logistica` its deliveries. Nobody owns the others: the
 * invoice points at its sale (`venta_id`), and so does each delivery.
 */
export type Venta = {
  id: string;
  numero: string;
  cliente: string;
  vendedor: string;
  total: number;
  estado: "CONFIRMADA" | "CANCELADA";
  /** What billing told this context: the invoice of the sale, once there is one. */
  factura_id: string | null;
  version: number;
};

export type Factura = {
  id: string;
  numero: string;
  nit: string;
  vence: string;
  cobrado: number;
  estado: "POR_COBRAR" | "COBRADA";
  venta_id: string;
  version: number;
};

export type Entrega = {
  id: string;
  numero: string;
  destino: string;
  estado: "EN_CAMINO" | "ENTREGADA";
  venta_id: string;
  version: number;
};

const estados = <Key extends string>(labels: Record<Key, string>) =>
  field.choice(Object.keys(labels) as Key[], {
    label: "Estado",
    readonly: true,
    labels: Object.fromEntries(
      Object.entries<string>(labels).map(([key, label]) => [key, { default: label }]),
    ),
  });
const propios = {
  id: field.text({ label: "Código", readonly: true }),
  numero: field.text({ label: "Número", readonly: true }),
  version: field.integer({ label: "Versión", readonly: true }),
};

export const ventaMeta = defineMeta({
  aggregate: "Venta",
  identity: "id",
  display: "numero",
  name: "Venta",
  fields: {
    ...propios,
    cliente: field.text({ label: "Cliente", required: true }),
    vendedor: field.text({ label: "Vendedor" }),
    total: field.integer({ label: "Total", readonly: true }),
    estado: estados({ CONFIRMADA: "Confirmada", CANCELADA: "Cancelada" }),
    factura_id: field.text({ label: "Factura", readonly: true }),
  },
});

export const facturaMeta = defineMeta({
  aggregate: "Factura",
  identity: "id",
  display: "numero",
  name: "Factura",
  fields: {
    ...propios,
    nit: field.text({ label: "NIT", required: true }),
    vence: field.text({ label: "Vence" }),
    cobrado: field.integer({ label: "Cobrado", readonly: true }),
    estado: estados({ POR_COBRAR: "Por cobrar", COBRADA: "Cobrada" }),
    venta_id: field.text({ label: "Venta", required: true }),
  },
});

export const entregaMeta = defineMeta({
  aggregate: "Entrega",
  identity: "id",
  display: "numero",
  name: "Entrega",
  fields: {
    ...propios,
    destino: field.text({ label: "Destino" }),
    estado: estados({ EN_CAMINO: "En camino", ENTREGADA: "Entregada" }),
    venta_id: field.text({ label: "Venta", required: true }),
  },
});

export const ventas = restEntity<Venta, "avisar" | "cancelar" | "corregir">(
  "comercial:venta",
  {
    list: "/ventas",
    edit: "PUT /ventas/{id}/edit",
    commands: {
      avisar: "POST /ventas/{id}/avisar",
      cancelar: "POST /ventas/{id}/cancelar",
      // One use case over the two: one transaction, both or neither.
      corregir: { route: "POST /ventas/{id}/corregir", changes: ["Venta", "Factura"] },
    },
    summary: { state: "estado" },
  },
);

export const facturas = restEntity<Factura, "cobrar">("facturacion:factura", {
  list: "/facturas",
  edit: "PUT /facturas/{id}/edit",
  commands: { cobrar: "POST /facturas/{id}/cobrar" },
  summary: { state: "estado" },
});

export const entregas = restEntity<Entrega, "entregar">("logistica:entrega", {
  list: "/entregas",
  edit: "PUT /entregas/{id}/edit",
  commands: { entregar: "POST /entregas/{id}/entregar" },
  summary: { state: "estado" },
});

export const VENTA = "V-42";
/** A sale nobody billed yet. */
export const VENTA_SIN_FACTURA = "V-43";

const refuse = (route: string, status: number, problem: Record<string, unknown>) =>
  new TransportError(route, status, {
    errors: [],
    extensions: {},
    retryable: false,
    next_step: "fix_request",
    ...problem,
  } as never);

/** What the service was asked to write, in order: `guardar /facturas/F-118`. */
export type Escrito = string;

/** The three services in memory. A tax number with letters is refused, as a real one does. */
export function servidorDeLaVenta() {
  const deVentas: Venta[] = [VENTA, VENTA_SIN_FACTURA].map((id, i) => ({
    id,
    numero: `Venta ${id.slice(2).padStart(4, "0")}`,
    cliente: ["Globex Bolivia", "Initech"][i]!,
    vendedor: "Ana Rojas",
    total: 1200,
    estado: "CONFIRMADA",
    factura_id: i === 0 ? "F-118" : null,
    version: 1,
  }));
  const deFacturas: Factura[] = [
    {
      id: "F-118",
      numero: "Factura 118",
      nit: "1023456",
      vence: "10 de enero",
      cobrado: 500,
      estado: "POR_COBRAR",
      venta_id: VENTA,
      version: 1,
    },
  ];
  const deEntregas: Entrega[] = (["La Paz", "Oruro"] as const).map((destino, i) => ({
    id: `E-${i + 1}`,
    numero: `Entrega ${i + 1}`,
    destino,
    estado: i === 0 ? "ENTREGADA" : "EN_CAMINO",
    venta_id: VENTA,
    version: 1,
  }));
  const rows: Record<string, { id: string; version: number }[]> = {
    ventas: deVentas,
    facturas: deFacturas,
    entregas: deEntregas,
  };
  const tables: Record<string, MemoryTable> = {
    "/ventas": { meta: ventaMeta, rows: deVentas as unknown as AnyRecord[] },
    "/facturas": { meta: facturaMeta, rows: deFacturas as unknown as AnyRecord[] },
    "/entregas": { meta: entregaMeta, rows: deEntregas as unknown as AnyRecord[] },
  };
  const escritos: Escrito[] = [];

  /** What a new one starts with, and the number the service gives it. */
  const nuevo: Record<string, () => AnyRecord> = {
    ventas: () => ({
      numero: `Venta ${String(42 + deVentas.length).padStart(4, "0")}`,
      cliente: "",
      vendedor: "",
      total: 0,
      estado: "CONFIRMADA",
      factura_id: null,
    }),
    facturas: () => ({
      numero: `Factura ${118 + deFacturas.length}`,
      nit: "",
      vence: "",
      cobrado: 0,
      estado: "POR_COBRAR",
      venta_id: "",
    }),
  };

  const validar = (route: string, values: AnyRecord) => {
    if (typeof values["nit"] !== "string" || /^\d*$/.test(values["nit"])) return;
    throw refuse(route, 422, {
      kind: "invalid",
      reason: "INVALID_VALUE",
      errors: [{ pointer: "#/values/nit", detail: "El NIT lleva solo números." }],
    });
  };

  function edit(route: string, kind: string, id: string, input: AnyRecord): unknown {
    const row = rows[kind]!.find((one) => one.id === id);
    if ((input["origin_version"] ?? 0) !== (row?.version ?? 0))
      throw refuse(route, 409, { kind: "conflict", reason: "STALE_AGGREGATE" });
    const values = input["values"] as AnyRecord;
    validar(route, values);
    if (row !== undefined) Object.assign(row, values, { version: row.version + 1 });
    else rows[kind]!.push({ ...nuevo[kind]!(), ...values, id, version: 1 } as never);
    escritos.push(`${row === undefined ? "crear" : "guardar"} ${kind}`);
    return { record: { ...rows[kind]!.find((one) => one.id === id) }, draft: null };
  }

  function handle(_method: Method, route: string, body: unknown): unknown {
    const found = /^\/(ventas|facturas|entregas)\/([^/]+)\/(\w+)$/.exec(route);
    if (found === null) return undefined;
    const [, kind, id, gesture] = found as unknown as [string, string, string, string];
    const input = (body ?? {}) as AnyRecord;
    if (gesture === "edit") return edit(route, kind, id, input);
    const row = rows[kind]!.find((one) => one.id === id) as AnyRecord | undefined;
    if (row === undefined) return undefined;
    const change = (one: AnyRecord, values: AnyRecord) =>
      Object.assign(one, values, { version: Number(one["version"]) + 1 });
    if (gesture === "corregir") {
      const { cliente, nit } = input;
      validar(route, { nit });
      const factura = deFacturas.find((one) => one.venta_id === id)!;
      change(row, { cliente });
      change(factura, { nit });
      escritos.push("corregir ventas y facturas");
      return { id };
    }
    escritos.push(`${gesture} ${kind}`);
    const answered: Record<string, AnyRecord> = {
      avisar: {},
      cancelar: { estado: "CANCELADA" },
      cobrar: { estado: "COBRADA", cobrado: 1200 },
      entregar: { estado: "ENTREGADA" },
    };
    return { ...change(row, answered[gesture]!) };
  }

  /** Somebody else, from another screen. */
  const otroEscribe = (kind: string, id: string, values: AnyRecord) => {
    const row = rows[kind]!.find((one) => one.id === id)!;
    Object.assign(row, values, { version: row.version + 1 });
  };
  return { tables, handle, escritos, rows, otroEscribe };
}
