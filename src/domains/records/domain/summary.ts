import type {
  SummaryFields,
  SummaryPart,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  recordKeyOf,
  recordNameOf,
  renditionUrl,
  storedFileOf,
  textOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import type { AnyRecord, Meta } from "@sincpro/criteria";

/**
 * What is known about ANY record, the same for every entity: its name and, when it has them,
 * a description, a state, a type, a picture and who made and last changed it.
 *
 * Context: a link, a chip, a card, the summary that floats from a name and the header of a
 * record all say the same few things about a record — only how much of it changes. Read once
 * here, from the model, they cannot disagree, and a new entity looks right without a line
 * written for it. What a record does not have is `null`, and nothing is drawn for it.
 *
 * Which field plays each part: the one the entity declares (`summary`), else
 * the first conventional name the model holds (`description`, `state`/`status`, `created_at`,
 * …). The name is the model's own `display`. The convention only knows English names: a model
 * whose state is `estado` and its description `descripcion` declares them —
 * `summary: { state: "estado", description: "descripcion" }` — or plays no such
 * part (no tag on top, no colour on its rows). Nothing is guessed: an entity may hold two
 * choices. It is the client's to say, never the Meta's: which field a screen shows as the state
 * is presentation, and sincpro_framework does not publish it (#266, decided).
 */
export type RecordSummary = {
  id: string;
  name: string;
  description: string | null;
  state: string | null;
  type: string | null;
  /** The picture's address, as the server sent it. */
  image: string | null;
  person: boolean;
  created: { at: string | null; by: string | null };
  updated: { at: string | null; by: string | null };
};

const CONVENTION: Readonly<Record<SummaryPart, readonly string[]>> = {
  description: ["description", "summary"],
  state: ["state", "status"],
  type: ["type", "kind", "category"],
  image: ["image", "image_url", "avatar", "avatar_url", "photo", "picture", "logo"],
  createdAt: ["created_at", "createdAt"],
  createdBy: ["created_by", "createdBy"],
  updatedAt: ["updated_at", "updatedAt"],
  updatedBy: ["updated_by", "updatedBy"],
};

const PARTS = Object.keys(CONVENTION) as SummaryPart[];

/** The field that plays each part. With a model, only fields it declares; without one (a
 *  record that came alone), the record's own keys. */
export function summaryFieldsOf(
  meta: Meta | null | undefined,
  record: AnyRecord,
  declared: SummaryFields = {},
): Partial<Record<SummaryPart, string>> {
  const holds = (name: string) =>
    meta?.fields ? name in meta.fields : Object.hasOwn(record, name);
  const found: Partial<Record<SummaryPart, string>> = {};
  for (const part of PARTS) {
    const name = declared[part] ?? CONVENTION[part].find(holds);
    if (name !== undefined) found[part] = name;
  }
  return found;
}

/** Where a picture a record holds is seen: the link it is, or the small rendition of a stored one
 *  (`Widget.IMAGE`). `null` when it holds none. */
export function pictureOf(value: unknown): string | null {
  const stored = storedFileOf(value);
  const link = stored === null ? value : renditionUrl(stored, "thumb");
  return typeof link === "string" && link !== "" ? link : null;
}

/**
 *     summaryOf(meta, invoice, { locale: "es" })
 *       -> { name: "F-2026-0004", state: "Pagada", created: { at: "4 ene 2026, 14:13", … } }
 */
export function summaryOf(
  meta: Meta | null | undefined,
  record: AnyRecord,
  options: { fields?: SummaryFields; locale?: string } = {},
): RecordSummary {
  const { fields = {}, locale } = options;
  const parts = summaryFieldsOf(meta, record, fields);
  const text = (part: SummaryPart): string | null => {
    const name = parts[part];
    return name === undefined
      ? null
      : textOf(meta, name, valueAt(meta, record, name), locale);
  };
  return {
    id: recordKeyOf(meta, record),
    name: recordNameOf(meta, record, locale),
    description: text("description"),
    state: text("state"),
    type: text("type"),
    image: parts.image === undefined ? null : pictureOf(valueAt(meta, record, parts.image)),
    person: fields.person ?? false,
    created: { at: text("createdAt"), by: text("createdBy") },
    updated: { at: text("updatedAt"), by: text("updatedBy") },
  };
}
