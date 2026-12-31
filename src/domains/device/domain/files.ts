/** A file to give to a person. */
export type SharedFile = {
  /** With its extension: `statement-2026-12.csv`. */
  readonly name: string;
  /** Its media type: `text/csv`, `application/pdf`. */
  readonly type: string;
  /** Text, or bytes. */
  readonly content: string | Uint8Array;
};

/**
 * How a file is given to a person: the port each platform implements its own way — a browser
 * downloads it, a phone opens its share sheet.
 *
 * Context: it ends once the platform took it. A person who closes the share sheet without
 * choosing refused nothing: no failure is told.
 */
export interface FileSharing {
  share(file: SharedFile): Promise<void>;
}
