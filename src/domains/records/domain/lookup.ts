import type { SummaryFields } from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  recordKeyOf,
  recordNameOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type KeySource,
  metadataOf,
} from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import {
  pictureOf,
  summaryFieldsOf,
} from "@sincpro/client-framework/domains/records/domain/summary";
import type { AnyRecord } from "@sincpro/criteria";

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
  source: KeySource | null | undefined,
  rows: readonly object[],
  summary: SummaryFields = {},
  locale?: string,
): LookupOption[] {
  const meta = metadataOf(source);
  return rows.map((row) => {
    const record = row as AnyRecord;
    const id = recordKeyOf(source, row);
    const label = recordNameOf(meta, row, locale) || id;
    const imageField = summaryFieldsOf(meta, row, summary).image;
    const picture =
      imageField === undefined ? null : pictureOf(valueAt(meta, row, imageField));
    const image = picture === null ? {} : { image: picture };
    return label === id
      ? { id, label, ...image, record }
      : { id, label, detail: id, ...image, record };
  });
}
