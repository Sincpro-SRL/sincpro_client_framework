import { relatedOf } from "@sincpro/client-framework/domains/fields/domain/related";

/**
 * A file a record holds — sincpro_framework's `StoredFile`, as a read answers it: its name as it
 * was sent, its type, its size, a link to see it (`url`), and for a picture its renditions,
 * `thumb` for a list's line and `view` for a record.
 *
 *     holdsFile(meta.fields.foto)                          -> true     (widget "image" or "file")
 *     storedFileOf({ key: "fotos/01a1e.jpg", name: "Directorio.jpg", … })   -> StoredFileValue
 *     storedFileOf("fotos/01a1e.jpg")                      -> null     (a bare key names nothing)
 *     renditionUrl(foto, "thumb")                          -> "/files/cGhv…"   (else the original's)
 *
 * Context: the model publishes such a field as `embedded` with the widget `file` — or `image`,
 * by its presentation —; read as any embedded value it was a section of its parts (key, name,
 * type…) and a list's cell its JSON. Drawn by its widget it is ONE value: the picture and the
 * name it was sent with, the name downloading it (web-ui's `FileValue`).
 */

/** A rendition of a stored picture, as answered. */
export type RenditionValue = {
  name: string;
  key: string;
  content_type: string;
  size: number;
  width: number;
  height: number;
  url?: string;
};

/** A stored file, as answered. */
export type StoredFileValue = {
  key: string;
  name: string;
  content_type: string;
  size: number;
  width?: number | null;
  height?: number | null;
  url?: string;
  renditions?: readonly RenditionValue[];
};

/** The widgets that draw a field as one file: sincpro_framework's `Widget.FILE` / `IMAGE`. */
export const FILE_WIDGETS: ReadonlySet<string> = new Set(["file", "image"]);

/** Whether a field holds a file — drawn as one value, by its widget. */
export function holdsFile(
  field: { widget?: string | undefined } | null | undefined,
): boolean {
  return field?.widget !== undefined && FILE_WIDGETS.has(field.widget);
}

/** The stored file a value is — `null` for nothing, or for anything that is not one. */
export function storedFileOf(value: unknown): StoredFileValue | null {
  if (typeof value !== "object" || value === null) return null;
  const held = value as Partial<StoredFileValue>;
  return typeof held.key === "string" && typeof held.name === "string"
    ? (held as StoredFileValue)
    : null;
}

/** The stored files a value holds: a list of them (`list[StoredFile]`), or a page of one. */
export function storedFilesOf(value: unknown): StoredFileValue[] {
  return relatedOf<unknown>(value).items.flatMap((one) => storedFileOf(one) ?? []);
}

/** Which file a value is, to find it in another answer: a stored one by its key, what an upload
 *  answered by itself. */
const fileIdentityOf = (value: unknown): unknown => storedFileOf(value)?.key ?? value;

/**
 * The files of a field as a person left them, over what the server answered of it since: the ones
 * it holds now, without the ones taken out, with the ones given since — each in its place.
 *
 *     filesOver([a, "up-1"], [a, "up-1", "up-2"], [a, b])   -> [a, b, "up-2"]    (b is up-1, stored)
 *     filesOver([a, b], [b], [a, b, c])                     -> [b, c]            (c, somebody else's)
 *
 * Context: the field holds the list whole, and a file sent travels as the id its upload answered.
 * What was given while a save travelled went out next with the ids of the save before — a photo
 * stored twice, or refused as used —, and a file the backend put by itself in a list with one
 * taken out was nowhere to be seen.
 *
 * `before`: the list the answer is of, `given` the one on the form now.
 */
export function filesOver(
  before: readonly unknown[],
  given: readonly unknown[],
  answered: readonly unknown[],
): unknown[] {
  const places = new Map(answered.map((one, at) => [fileIdentityOf(one), at]));
  const found = before.map((one) => places.get(fileIdentityOf(one)));
  // What was sent as an id comes back as a file: the same ones, in the same order.
  const known = new Set(found);
  const born = answered.flatMap((_, at) => (known.has(at) ? [] : [at]));
  const unknown = before.flatMap((_, at) => (found[at] === undefined ? [at] : []));
  if (born.length === unknown.length)
    for (const [turn, at] of unknown.entries()) found[at] = born[turn];
  const left = new Map(before.map((one, at) => [fileIdentityOf(one), at]));
  const kept = given.flatMap((one) => {
    const at = left.get(fileIdentityOf(one));
    if (at === undefined) return [one];
    const now = found[at];
    return now === undefined ? [] : [answered[now]];
  });
  const theirs = new Set(found);
  return [...kept, ...answered.filter((_, at) => !theirs.has(at))];
}

/** Where to see the rendition `name` of a stored picture — the original's link when it has
 *  none (a file put whole, a picture smaller than the rendition). */
export function renditionUrl(file: StoredFileValue, name: string): string | undefined {
  return file.renditions?.find((one) => one.name === name)?.url ?? file.url;
}
