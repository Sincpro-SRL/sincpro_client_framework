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
 * | `related`  | the records somewhere else that point back          | their own list             |
 * | `files`    | several files (the photos of a delivery)            | a grid, or a list of files |
 * | `file`     | one file                                            | its picture and its name   |
 * | `relation` | one record of somewhere else (a sale's customer)    | a picker of them           |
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
export type FieldKind<Target = never> =
  | { kind: "embedded"; parts: readonly string[] }
  | { kind: "lines"; field: FieldMeta }
  | { kind: "related"; target: Target }
  | { kind: "relation"; target: Target; relation: RelationField }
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
 * `target` is who answers for what the field points at — the collection, or the entity, its records
 * are searched in. Without one there is no list and no picker: its lines are edited in the record,
 * and its key is the text it is. Given one, a field that only holds a value holds the key of one of
 * them, though its structure does not say so: a country chosen among the ones a screen has.
 */
export function fieldKindOf<Target = never>(
  meta: Meta | null | undefined,
  name: string,
  target?: Target,
): FieldKind<Target> {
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
  if (holdsRichText(field)) return { kind: "richText" };
  if (target === undefined) return { kind: "plain" };
  const keyAlone = {
    key: name,
    relation: name,
    target: name,
    many: false,
    held: false,
    field,
  };
  return { kind: "relation", target, relation: keyAlone };
}
