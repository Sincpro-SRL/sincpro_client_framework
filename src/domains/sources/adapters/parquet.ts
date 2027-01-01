import {
  field,
  type MetaOf,
  metaOfRows,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  type Decoder,
  TransportError,
} from "@sincpro/client-framework/domains/server/entrypoints";
import { fromLoader } from "@sincpro/client-framework/domains/sources/adapters/loader";
import type {
  DescribedRows,
  LoadedSource,
} from "@sincpro/client-framework/domains/sources/domain/source";
import type {
  AnyRecord,
  Awaitable,
  Count,
  Dropped,
  Envelope,
  FieldMeta,
} from "@sincpro/criteria";
import {
  type FileMetaData,
  parquetMetadata,
  parquetReadObjects,
  type SchemaElement,
} from "hyparquet";

/**
 * Parquet, read here — the `[optional]` entry `@sincpro/client-framework/parquet`, over `hyparquet`
 * (an optional peer): a file as the rows of a collection, and a server's answer as JSON would have
 * sent it.
 *
 *     // a file: searched, grouped and crossed with nobody behind
 *     const sales = defineCollection({ source: fromParquet("/reports/sales-2026.parquet") });
 *
 *     // a search of two million records: Accept says Parquet is read, the server answers it,
 *     // and the screen gets the same page — records, cursor, count — it gets from JSON
 *     restTransport({ base: "/v1", decoders: [parquetDecoder] })
 *
 * Context: a JSON page of millions is the slowest, largest way to send them; a search of
 * sincpro_framework answers Parquet past its `parquet_above`, only to a caller that says it reads it.
 * Every value comes back as the JSON wire writes it, so nothing above the transport
 * changes: a decimal as its exact text, a day as `"2026-11-01"`, an instant as ISO text, an
 * integer as a number, what the server wrote as JSON text (`json` in the footer) parsed back.
 * The cursor, the count and the model's version travel in the file's footer.
 *
 * One limit, said: hyparquet reads a decimal as a JavaScript number, written back here as text
 * at the column's scale — exact while the unscaled value stays below 2^53 (with two decimals,
 * amounts up to ninety thousand billion).
 */

export const PARQUET = "application/vnd.apache.parquet";

/** What the footer of a sincpro_framework Parquet answer says beside the records. */
export type ParquetFooter = {
  /** The response's field holding the records: `entries`. */
  records: string;
  cursor: string | null;
  count: Count | null;
  model_version: string;
  dropped: Dropped[];
  /** The columns written as JSON text: a value object, a translated text. */
  json?: string[];
};

const ENVELOPE = "sincpro";

const pad = (value: number, size = 2) => String(value).padStart(size, "0");

/** A day as the wire writes it: days since 1970-01-01 → `"2026-11-01"`. */
function dayOf(days: number): string {
  const at = new Date(days * 86_400_000);
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
}

/** An instant as the wire writes it, to the microsecond: `"2026-11-06T14:30:00.123456Z"`. */
function instantOf(micros: bigint): string {
  // Floored to the second, so an instant before 1970 keeps its fraction on the right side.
  const fraction = ((micros % 1_000_000n) + 1_000_000n) % 1_000_000n;
  const seconds = (micros - fraction) / 1_000_000n;
  const at = new Date(Number(seconds) * 1000);
  return `${at.toISOString().slice(0, 19)}.${pad(Number(fraction), 6)}Z`;
}

/**
 * Each top-level decimal column: its scale, and whether hyparquet already scaled it — it does
 * for one whose converted type says DECIMAL; one only its logical type says so comes unscaled.
 */
type Decimal = { scale: number; scaled: boolean };

/** The decimal columns at the top of the file's schema. */
function decimalScales(metadata: FileMetaData): Map<string, Decimal> {
  const scales = new Map<string, Decimal>();
  const [root, ...elements] = metadata.schema;
  let index = 0;
  const top = root?.num_children ?? 0;
  for (let column = 0; column < top && index < elements.length; column += 1) {
    const element = elements[index]!;
    const converted = element.converted_type === "DECIMAL";
    if (converted || element.logical_type?.type === "DECIMAL") {
      const logical = element.logical_type as { scale?: number } | undefined;
      scales.set(element.name, {
        scale: element.scale ?? logical?.scale ?? 0,
        scaled: converted,
      });
    }
    index += 1 + descendants(elements, index);
  }
  return scales;
}

/** How many schema elements a nested column holds below the one at `at`. */
function descendants(elements: readonly SchemaElement[], at: number): number {
  let count = 0;
  let pending = elements[at]?.num_children ?? 0;
  let next = at + 1;
  while (pending > 0 && next < elements.length) {
    count += 1;
    pending -= 1;
    pending += elements[next]?.num_children ?? 0;
    next += 1;
  }
  return count;
}

/** One value as the JSON wire writes it. */
/** An unscaled decimal (an integer, a bigint) as its exact text at `scale`. */
function scaledText(unscaled: number | bigint, scale: number): string {
  const digits = BigInt(unscaled);
  const negative = digits < 0n;
  const text = (negative ? -digits : digits).toString().padStart(scale + 1, "0");
  const whole = scale === 0 ? text : `${text.slice(0, -scale)}.${text.slice(-scale)}`;
  return negative ? `-${whole}` : whole;
}

/** What the server wrote as JSON text, read back — left as it is when it is no JSON. */
function parsedJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function wireValue(value: unknown, decimal: Decimal | undefined, json: boolean): unknown {
  if (value === null || value === undefined) return null;
  if (decimal !== undefined) {
    if (!decimal.scaled && (typeof value === "number" || typeof value === "bigint"))
      return scaledText(value, decimal.scale);
    if (typeof value === "number") return value.toFixed(decimal.scale);
  }
  if (typeof value === "bigint")
    return value <= BigInt(Number.MAX_SAFE_INTEGER) &&
      value >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  if (json && typeof value === "string") return parsedJson(value);
  return value;
}

/**
 * The records of a sincpro_framework Parquet file — an answer's body, an export downloaded —
 * each as the JSON wire writes it, and what its footer says.
 *
 *     const { records, footer } = await parquetRecords(await download.blob().then((b) => b.arrayBuffer()));
 */
export async function parquetRecords(
  bytes: ArrayBuffer,
): Promise<{ records: AnyRecord[]; footer: ParquetFooter | null }> {
  const metadata = parquetMetadata(bytes);
  const said = metadata.key_value_metadata?.find((one) => one.key === ENVELOPE)?.value;
  const footer = said ? (JSON.parse(said) as ParquetFooter) : null;
  const scales = decimalScales(metadata);
  const json = new Set(footer?.json ?? []);
  const rows = await parquetReadObjects({
    file: bytes,
    metadata,
    parsers: {
      dateFromDays: dayOf,
      timestampFromMicroseconds: instantOf,
      timestampFromMilliseconds: (millis: bigint) => instantOf(millis * 1000n),
      timestampFromNanoseconds: (nanos: bigint) => instantOf(nanos / 1000n),
    },
  });
  const records = rows.map((row) => {
    const record: AnyRecord = {};
    for (const [name, value] of Object.entries(row))
      record[name] = wireValue(value, scales.get(name), json.has(name));
    return record;
  });
  return { records, footer };
}

/**
 * A Parquet answer read into the envelope a page is built from — what JSON would have sent:
 * the records under the response's own field, the cursor, the count, the model's version.
 */
export async function readParquetAnswer(response: Response): Promise<Envelope & AnyRecord> {
  const { records, footer } = await parquetRecords(await response.arrayBuffer());
  return {
    [footer?.records ?? "records"]: records,
    cursor: footer?.cursor ?? null,
    count: footer?.count ?? null,
    model_version: footer?.model_version ?? "",
    dropped: footer?.dropped ?? [],
  };
}

/** What `restTransport({ decoders })` takes: the media type it reads, and how. */
export const parquetDecoder: Decoder = { mediaType: PARQUET, decode: readParquetAnswer };

/** A column as a field: what the file says each of its values is. Nothing for a shape of its own. */
function fieldOfColumn(column: SchemaElement): FieldMeta | undefined {
  const { converted_type: converted, logical_type: logical, type } = column;
  const nullable = column.repetition_type !== "REQUIRED";
  const said = nullable ? ({ nullable } as const) : {};
  if (converted === "LIST" || logical?.type === "LIST") return field.tags(said);
  if ((column.num_children ?? 0) > 0) return undefined;
  if (type === "BOOLEAN") return field.boolean(said);
  if (converted === "DECIMAL" || logical?.type === "DECIMAL")
    return field.number({ ...said, exact: true });
  if (converted === "DATE" || logical?.type === "DATE") return field.date(said);
  if (converted?.startsWith("TIMESTAMP") || logical?.type === "TIMESTAMP" || type === "INT96")
    return field.datetime(said);
  if (type === "FLOAT" || type === "DOUBLE") return field.number(said);
  if (type === "INT32" || type === "INT64") return field.integer(said);
  return field.text(said);
}

/**
 * The structure of a file, as the file says it: an amount is an amount and a day is a day, whatever
 * their values look like. What a file does not say — which column tells a row from another, what names
 * one — is read off its rows, as of any data nobody described.
 */
function structureOf<T extends object>(
  rows: readonly T[],
  { schema }: FileMetaData,
  identity: string | undefined,
): MetaOf<T> {
  const guessed = metaOfRows(rows, identity);
  const columns = new Map<string, FieldMeta | undefined>();
  const [, ...elements] = schema;
  for (let at = 0; at < elements.length; at += 1 + descendants(elements, at))
    columns.set(elements[at]!.name, fieldOfColumn(elements[at]!));
  return {
    ...guessed,
    fields: Object.fromEntries(
      Object.entries(guessed.fields).map(([name, one]) => [
        name,
        { ...one, ...columns.get(name) },
      ]),
    ),
  };
}

/** Where a file is: its address, its bytes, one a person chose, or whoever brings it. */
export type ParquetFile = string | ArrayBuffer | Blob | (() => Awaitable<ArrayBuffer | Blob>);

async function bytesOf(file: ParquetFile): Promise<ArrayBuffer> {
  if (typeof file === "function") return bytesOf(await file());
  if (file instanceof ArrayBuffer) return file;
  if (typeof file !== "string") return file.arrayBuffer();
  const response = await fetch(file);
  if (!response.ok) throw new TransportError(file, response.status, null);
  return response.arrayBuffer();
}

/**
 * The rows of a Parquet file, brought when somebody first asks, and searched, ordered, grouped and
 * crossed here.
 *
 *     const sales = fromParquet<Sale>("/reports/sales-2026.parquet", { meta: saleMeta });
 *     const chosen = fromParquet(fileSomebodyChose);   // its structure is the one the file says
 *     useCollection(defineCollection({ source: sales }));
 *
 * Context: a report of a closed year is a file, and no server has to be asked about it again. A
 * million rows are read in under a second and grouped in a third of one, but in the thread that asks:
 * past a few hundred thousand, `fromWorker` leaves the page free.
 */
export function fromParquet<T extends object = AnyRecord>(
  file: ParquetFile,
  { meta, identity }: DescribedRows<T> = {},
): LoadedSource<T> {
  let schema: FileMetaData | undefined;
  const load = async () => {
    const bytes = await bytesOf(file);
    schema = parquetMetadata(bytes);
    return (await parquetRecords(bytes)).records as T[];
  };
  return fromLoader(load, { meta: meta ?? ((rows) => structureOf(rows, schema!, identity)) });
}
