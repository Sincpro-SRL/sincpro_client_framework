import {
  type Figure,
  figuresOf,
  type Measures,
  measuresOf,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import type { Measure, Meta } from "@sincpro/criteria";
import { useMemo } from "react";

/**
 * What is worked out of each group of a set, as it is asked (`measures`) and as it is drawn
 * (`figures`): the same two while they say the same.
 *
 * Context: a screen writes them where it draws, so they are another object on every draw, and asking
 * again for that is a request per keystroke. They are compared by what they say.
 */
export function useFigures(
  { meta, locale }: { meta: Meta | null; locale: string | undefined },
  asked: Measures,
): { measures: Readonly<Record<string, Measure>>; figures: readonly Figure[] } {
  const said = JSON.stringify(measuresOf(asked, meta));
  const measures = useMemo(() => JSON.parse(said) as Record<string, Measure>, [said]);
  const figures = useMemo(() => figuresOf(measures, meta, locale), [measures, meta, locale]);
  return { measures, figures };
}
