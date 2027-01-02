import {
  type Figure,
  figuresOf,
  measuresOf,
  type PivotMeasures,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  isWorkedOut,
  type WorkedOutFigures,
  workedOutOf,
  writtenOf,
} from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import { useSameList } from "@sincpro/client-framework/domains/screens/infrastructure/use-same-list";
import type { Measure, Meta } from "@sincpro/criteria";
import { useMemo } from "react";

/**
 * What is worked out of each group of a set: as it is asked of whoever has the rows (`measures`), what is
 * made here of what they answer (`workedOut`), and how each one is drawn (`figures`). The same three
 * while they say the same.
 *
 * Context: a screen writes them where it draws, so they are another object on every draw, and asking
 * again for that is a request per keystroke. They are compared by what they say. What one is made with
 * is a function, which says nothing: written where it is drawn it is another one each time, and costs a
 * sum, never a request.
 */
export function useFigures(
  { meta, locale }: { meta: Meta | null; locale: string | undefined },
  asked: PivotMeasures,
): {
  measures: Readonly<Record<string, Measure>>;
  workedOut: WorkedOutFigures;
  figures: readonly Figure[];
} {
  const written = writtenOf(asked, meta);
  const said = JSON.stringify(written);
  const measures = useMemo(
    () => measuresOf(JSON.parse(said) as Record<string, Measure>),
    [said],
  );
  const figures = useMemo(
    () => figuresOf(JSON.parse(said) as Record<string, Measure>, meta, locale),
    [said, meta, locale],
  );
  const own = useSameList(Object.values(written).filter(isWorkedOut));
  const workedOut = useMemo(
    () => workedOutOf(written),
    // What was written says the same while its text and its functions do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [said, own],
  );
  return { measures, workedOut, figures };
}
