import type { SummaryFields } from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  recordKeyOf,
  recordNameOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  pictureOf,
  summaryFieldsOf,
} from "@sincpro/client-framework/domains/records/domain/summary";
import type { AnyRecord, Meta } from "@sincpro/criteria";

/** A record as a choice: its key, the name it is read by, and what tells it from another. */
export type LookupOption = {
  id: string;
  label: string;
  detail?: string;
  image?: string;
  /** The row it was read from: what an entity's own presentation draws the choice with. */
  record?: AnyRecord;
};

/**
 * A record as a choice: what a many2one select, a «share with» and ⌘K show for it.
 *
 * Context: sincpro_framework answers this question on its own — `LiteralSearch`, the entity's
 * `DEFAULT_LITERAL_SEARCH` and `DEFAULT_DISPLAY` — and publishes both in the model definition
 * (`meta.search`, `meta.display`). So a choice is read from the model: its key is the field a
 * record is fetched by, its label the display, and the key again beside it when the two differ
 * («Globex Bolivia · C-004»), which is what tells two «Globex» apart. Its picture is the
 * record's summary image (`entity(…, { summary })`): a person is chosen by their face.
 */
export function lookupOf(
  meta: Meta | null | undefined,
  rows: readonly AnyRecord[],
  summary: SummaryFields = {},
  locale?: string,
): LookupOption[] {
  return rows.map((row) => {
    const id = recordKeyOf(meta, row);
    const label = recordNameOf(meta, row, locale);
    const imageField = summaryFieldsOf(meta, row, summary).image;
    const picture =
      imageField === undefined ? null : pictureOf(valueAt(meta, row, imageField));
    const image = picture === null ? {} : { image: picture };
    return label === id
      ? { id, label, ...image, record: row }
      : { id, label, detail: id, ...image, record: row };
  });
}
