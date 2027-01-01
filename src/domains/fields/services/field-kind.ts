import {
  hasRole,
  type Records,
  type RecordsWith,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { fieldMetaOf } from "@sincpro/client-framework/domains/fields/domain/field-place";
import {
  type RelationField,
  relationFieldOf,
} from "@sincpro/client-framework/domains/fields/domain/relation";
import { holdsRichText } from "@sincpro/client-framework/domains/fields/domain/rich-text";
import { holdsFile } from "@sincpro/client-framework/domains/fields/domain/stored-file";
import { isMoneyDefinition } from "@sincpro/client-framework/domains/fields/services/present";
import type { FieldMeta, Meta } from "@sincpro/criteria";

/**
 * What a field of a record is, read once from its model: which piece of a form draws it.
 *
 * | Kind       | What it is                                          | In a form                  |
 * | ---------- | --------------------------------------------------- | -------------------------- |
 * | `embedded` | one value the record holds (a payment's receipt)    | a section of its fields    |
 * | `lines`    | a list the record holds and saves (an invoice's)    | the lines, edited whole    |
 * | `related`  | the records of a declared entity that point back    | that entity's own list     |
 * | `files`    | several files (the photos of a delivery)            | a grid, or a list of files |
 * | `file`     | one file                                            | its picture and its name   |
 * | `relation` | one record of a declared entity (a sale's customer) | a picker of that entity    |
 * | `choices`  | several of the values of a choice                   | a list of checks           |
 * | `boolean`  | yes or no                                           | a check with its label     |
 * | `richText` | formatted text                                      | the editor                 |
 * | `plain`    | a value of one type                                 | the control of its type    |
 * | `whole`    | records or values no control writes (a many2many)   | read, never typed over     |
 *
 * Context: what drew a field answered this along the way, in a chain of a dozen `if`s mixed with
 * how each one looks — so what a field is could be neither read nor tested apart from a screen, and
 * what fell through the chain was a text box: a many2many named by a screen read
 * «[object Object]», and a letter typed there replaced the records with that text.
 */
export type FieldKind =
  | { kind: "embedded"; parts: readonly string[] }
  | { kind: "lines"; field: FieldMeta }
  | { kind: "related"; target: RecordsWith<"search"> }
  | { kind: "relation"; target: RecordsWith<"search">; relation: RelationField }
  | { kind: "file" | "files"; isImage: boolean }
  | { kind: "choices" | "boolean" | "richText" | "plain" | "whole" };

/** What an embedded value is: a money is one value, never an amount and a currency apart; any
 *  other, its fields; several of them, lines of the record. */
function embeddedKind(field: FieldMeta, isInside: boolean): FieldKind {
  if (field.many === true)
    // A list inside an embedded value is no list of the record's.
    return isInside || !field.definition ? { kind: "whole" } : { kind: "lines", field };
  if (field.widget === "money" || isMoneyDefinition(field.definition))
    return { kind: "plain" };
  return field.definition
    ? { kind: "embedded", parts: Object.keys(field.definition.fields) }
    : { kind: "whole" };
}

/**
 * The kind of the field `name` — a field of the record, or one of a value it embeds
 * (`receipt.number`).
 *
 * `declared` is the entity the application declared for what the field points at. Of one nobody
 * declared, or whose records nobody can search, there is no list and no picker: its lines are edited
 * in the record, and its key is the text it is.
 */
export function fieldKindOf(
  meta: Meta | null | undefined,
  name: string,
  declared?: Records,
): FieldKind {
  const target = declared !== undefined && hasRole(declared, "search") ? declared : undefined;
  const field = fieldMetaOf(meta, name);
  if (field === undefined) return { kind: "plain" };
  if (holdsFile(field))
    return {
      kind: field.many === true ? "files" : "file",
      isImage: field.widget === "image",
    };
  const isInside = meta?.fields[name] === undefined;
  const relation = relationFieldOf(meta, name);
  if (field.type === "one2many" && !isInside)
    return target === undefined ? { kind: "lines", field } : { kind: "related", target };
  if (field.type === "embedded") return embeddedKind(field, isInside);
  if (relation !== undefined && !relation.many && target !== undefined)
    return { kind: "relation", relation, target };
  if (field.kind === "relation") return { kind: "whole" };
  if (field.type.endsWith("[]") && (field.choices?.length ?? 0) > 0)
    return { kind: "choices" };
  if (field.type === "boolean") return { kind: "boolean" };
  return { kind: holdsRichText(field) ? "richText" : "plain" };
}
