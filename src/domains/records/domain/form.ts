import type { SummaryFields } from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  BOOKKEEPING,
  holdsFile,
  STAMPS,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { isMoneyDefinition } from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import { summaryFieldsOf } from "@sincpro/client-framework/domains/records/domain/summary";
import type { Meta } from "@sincpro/criteria";

/**
 * What a form shows: its fields, the relations that are a page each, and the embedded values
 * that are a section each.
 */
export type FormLayout = { fields: string[]; pages: string[]; sections: string[] };

/**
 * What a record's form shows when the screen names nothing: its fields, and the pages beside
 * them — read from the model, in the order it declares.
 *
 * Context: the default form must be useful on any entity, not a dump of every key. So:
 *
 * - the framework's stamps (`version`, who made and changed it and when, `archived_at`) are not
 *   fields: the paper says them on its last line (`Record.Audit`) and the activity says the
 *   rest; the picture is not a text box;
 * - a read-only identity is the record's name, not a field to look at;
 * - a many2one is written by its KEY (`customer_id`, a picker of customers): the expanded
 *   relation beside it (`customer`) would be the same thing twice;
 * - a one2many is a page of its own — a list, not a field;
 * - a value object the record embeds (a payment's receipt) is a section of its own fields, read
 *   from its definition (`sections`, each field named `recibo.numero`); a money stays a field, and
 *   so does a file or a picture (`widget: file` / `image`), drawn with its own control;
 * - a list of values and a many2many the backend cannot write yet are left to the screen.
 */
export function formOf(
  meta: Meta | null | undefined,
  summary: SummaryFields = {},
): FormLayout {
  if (!meta) return { fields: [], pages: [], sections: [] };
  const parts = summaryFieldsOf(meta, {}, summary);
  const told = new Set(
    [parts.createdAt, parts.createdBy, parts.updatedAt, parts.updatedBy, parts.image].filter(
      (name): name is string => name !== undefined,
    ),
  );
  const keys = new Set(
    Object.values(meta.fields)
      .map((field) => (field.kind === "relation" ? field.identified_by : undefined))
      .filter((name): name is string => typeof name === "string" && name in meta.fields),
  );
  const fields: string[] = [];
  const pages: string[] = [];
  const sections: string[] = [];
  for (const [name, field] of Object.entries(meta.fields)) {
    if (BOOKKEEPING.has(name) || STAMPS.has(name) || told.has(name)) continue;
    if (name === meta.identity && field.readonly) continue;
    if (field.kind === "embedded") {
      // A file is one value, with a control of its own: never its key, its name and its size.
      // Several — the photos of a delivery — are a page of their own, as any list is.
      if (holdsFile(field)) {
        (field.many === true ? pages : fields).push(name);
        continue;
      }
      if (field.many === true) continue;
      // A money is one value, with a control of its own too; any other value object is its fields.
      if (field.widget === "money" || isMoneyDefinition(field.definition)) fields.push(name);
      else if (field.definition) sections.push(name);
      continue;
    }
    if (field.kind === "relation") {
      if (field.type === "one2many") pages.push(name);
      else if (!field.many && !(field.identified_by && keys.has(field.identified_by)))
        fields.push(name);
      continue;
    }
    fields.push(name);
  }
  return { fields, pages, sections };
}
