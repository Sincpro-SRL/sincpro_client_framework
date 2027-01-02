/**
 * The parts any record may have beside its name: what a link, a card or a record's header says
 * about it, whatever it is a record of.
 */
export type SummaryPart =
  | "description"
  | "state"
  | "type"
  | "image"
  | "createdAt"
  | "createdBy"
  | "updatedAt"
  | "updatedBy";

/**
 * Which field of a structure plays each part, when it is not the conventional one. `person`: its
 * records are people or companies.
 *
 * Context: declared once, beside its `meta`, because it is what the structure IS, not how one
 * screen draws it; how a platform reads a record's summary from it is the platform's.
 */
export type SummaryFields<Name extends string = string> = Partial<
  Record<SummaryPart, Name>
> & { person?: boolean };
