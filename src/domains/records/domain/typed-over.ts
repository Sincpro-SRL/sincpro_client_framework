import {
  holdsFile,
  keyFieldOf,
  relatedOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { filesOver } from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import { changesOf } from "@sincpro/client-framework/domains/records/domain/edit";
import {
  editableLines,
  lineIdentityOf,
  linesStored,
} from "@sincpro/client-framework/domains/records/domain/lines";
import type { AnyRecord, Meta } from "@sincpro/criteria";

/**
 * What stays typed when a record is read again with a person writing on it.
 *
 * Context: any write that names a record reads it again — its own save, a Command from a button,
 * the upload of a file —, and nobody stops typing meanwhile. An answer that replaced the form
 * erased what was typed since; one that was left out kept the form on a version that no longer
 * existed, and the next save was refused as if somebody else had written it. Two questions, then:
 * after the caller's OWN write, what was typed since it was sent (`typedOver`: the rest is in the
 * answer); after any other reading, whether it moved a field being typed (`isWrittenOver`).
 */

const isLines = (value: unknown): value is AnyRecord[] =>
  Array.isArray(value) && value.every((one) => typeof one === "object" && one !== null);

const itemsOf = (value: unknown): readonly unknown[] => relatedOf<unknown>(value).items;

/** Whether a field holds several files: a list where one given and one taken out never collide. */
const holdsFiles = (meta: Meta | null | undefined, name: string): boolean =>
  meta?.fields[name]?.many === true && holdsFile(meta.fields[name]);

/**
 * What is typed, with the fields of several files over what was answered of them (`filesOver`):
 * a photo given here and one put there by somebody else are both there, whoever was first.
 *
 *     filesTyped(meta, { photos: [a] }, { photos: ["up-1"] }, { photos: [a, b] })
 *       -> { photos: ["up-1", b] }
 */
export function filesTyped(
  meta: Meta | null | undefined,
  shown: AnyRecord,
  typed: AnyRecord,
  answered: AnyRecord,
): AnyRecord {
  return Object.fromEntries(
    Object.entries(typed).map(([name, value]) => [
      name,
      holdsFiles(meta, name)
        ? filesOver(itemsOf(shown[name]), itemsOf(value), itemsOf(answered[name]))
        : value,
    ]),
  );
}

/**
 * What was typed since the caller's own write was sent, over what the server answered: a field
 * left as it was sent is the answer's — the server may have trimmed it —; a list of records takes
 * the ids and the totals the server gave each line, and keeps what was typed in it; a list of
 * files, the ones it stored in place of the ids they were sent by.
 *
 * `sent`: every value on screen when the write went out.
 *
 *     typedOver(meta, { name: "Ana " }, { name: "Ana ", phone: "2" }, { name: "Ana" })
 *       -> { phone: "2" }
 */
export function typedOver(
  meta: Meta | null | undefined,
  sent: AnyRecord,
  typed: AnyRecord,
  answered: AnyRecord,
): AnyRecord {
  const stays: AnyRecord = {};
  for (const [name, value] of Object.entries(typed)) {
    if (value === sent[name]) continue;
    if (holdsFiles(meta, name)) {
      stays[name] = filesOver(itemsOf(sent[name]), itemsOf(value), itemsOf(answered[name]));
      continue;
    }
    const field = meta?.fields[name];
    const before = editableLines(sent[name], field);
    if (!isLines(value) || !isLines(before)) {
      stays[name] = value;
      continue;
    }
    const stored = editableLines(answered[name], field);
    const lines =
      stored === null ? null : linesStored(before, value, stored, lineIdentityOf(field));
    // A list the server answered in another shape: nobody can say which line was being typed,
    // and written back by guess it would double or delete one. The server's list stays.
    if (lines !== null) stays[name] = lines;
  }
  return stays;
}

/**
 * Whether an answer moved a field that is being typed: somebody else wrote it, which is for the
 * save to say (a 409), never settled here in silence. Several files are the exception: two lists
 * of them are put together with nothing lost (`filesTyped`).
 *
 *     isWrittenOver({ name: "Ana" }, { name: "" }, { name: "María" })  -> true
 *     isWrittenOver({ name: "Ana" }, { name: "" }, { name: "", phone: "9" })  -> false
 */
export function isWrittenOver(
  typed: AnyRecord,
  shown: AnyRecord,
  answered: AnyRecord,
  meta?: Meta | null,
): boolean {
  const moved = changesOf(shown, answered);
  return Object.keys(changesOf(answered, typed)).some(
    (name) => name in moved && !holdsFiles(meta, name),
  );
}

/**
 * What the form is over when the caller's own write is read back: the answer — unless somebody
 * wrote right after it on a field typed since. Those fields, and the version, are then as the
 * write left them: the next save meets theirs (a 409), and so does any reading before it, which
 * still finds that they moved.
 *
 *     sinceOwn({ note: "b" }, { note: "a", version: 2 }, { note: "theirs", phone: "9", version: 3 })
 *       -> { note: "a", phone: "9", version: 2 }
 */
export function sinceOwn(
  typed: AnyRecord,
  left: AnyRecord | null,
  answered: AnyRecord,
): AnyRecord {
  if (left === null || left["version"] === answered["version"]) return answered;
  const moved = changesOf(left, answered);
  const theirs = Object.keys(changesOf(answered, typed)).filter((name) => name in moved);
  if (theirs.length === 0) return answered;
  return {
    ...answered,
    ...Object.fromEntries(theirs.map((name) => [name, left[name]])),
    version: left["version"],
  };
}

/** The record a write left, as its answer says it: the answer itself — a use case of the
 *  application's — or, in sincpro_framework's `ResponseEdit`, what it carries under the record's own
 *  name, with its version; `null` when it says none. */
export function storedOf(
  answer: unknown,
  meta: Meta | null | undefined,
  key: string,
): AnyRecord | null {
  if (typeof answer !== "object" || answer === null) return null;
  const identity = keyFieldOf(meta);
  if (String((answer as AnyRecord)[identity]) === key) return answer as AnyRecord;
  const found = Object.values(answer).find(
    (one: unknown): one is AnyRecord =>
      typeof one === "object" &&
      one !== null &&
      String((one as AnyRecord)[identity]) === key &&
      typeof (one as AnyRecord)["version"] === "number",
  );
  return found ?? null;
}
