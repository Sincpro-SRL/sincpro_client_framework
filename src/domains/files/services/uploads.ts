import { failureOf } from "@sincpro/client-framework/domains/common/domain/failures";
import {
  clientCopy,
  WordedError,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type Transport,
  uploadTo,
} from "@sincpro/client-framework/domains/server/entrypoints";
import type { Problem } from "@sincpro/criteria";

/** A save that waited for a file, and the file did not get there: nothing was stored. */
export class FileNotSent extends WordedError {
  readonly heading = clientCopy().upload.notStored.heading;
  constructor(
    /** The fields it was for. */
    readonly fields: readonly string[],
  ) {
    super(clientCopy().upload.notStored.sentence);
    this.name = "FileNotSent";
  }
}

/** What a file being sent is for: the field of a record it goes into. */
export type UploadAbout = {
  /** The entity's key (`aggregate`): `"Organo"`. */
  entity: string;
  /** The record's id — a new one's too, when the framework gave it one —; `null` when none yet. */
  id: string | null;
  /** The field it goes into: `"foto"`, or a rich text's `"cuerpo"` for a picture inside it. */
  field: string;
};

/** Where a file goes, as the application's Command answered it. */
export type Published = {
  /** Where its bytes are sent: the service's `/files/uploads/{id}`, or a bucket's signed URL. */
  link: string;
  /** What the field holds once the bytes are there, as the Command that saves it takes it. The
   *  framework's `Edit` takes the file as the record will hold it (`StoredFile`: its key, name,
   *  type and size) and refuses an id; a Command of the application's may take the upload's id.
   *  Left out when the backend already put it in the record (its Command claims the upload): the
   *  record is read again. */
  value?: unknown;
  /** Where the file is seen — a picture inside a rich text: `/media/…`, a CDN's address. */
  src?: string;
  /** What a picture shows, for whoever cannot see it. */
  alt?: string;
};

/**
 * How a file a person chose reaches the backend — the application's, because sincpro_framework
 * publishes no route for it: a Command of its own asks for an upload id (`ObjectStorage.publish`
 * with `Access.WRITE`, what it may be, how large), and the next Command holds it.
 *
 *     uploads={{
 *       publish: async (file, { entity, id, field }, signal) => {
 *         const { upload_id, key } = await media.execute(new CommandStartUpload(entity, id, field, file.name), { signal });
 *         return {
 *           link: `/files/uploads/${upload_id}`,
 *           value: { key, name: file.name, content_type: file.type, size: file.size },
 *         };
 *       },
 *     }}
 */
export type Uploads = {
  publish: (file: File, about: UploadAbout, signal: AbortSignal) => Promise<Published>;
};

/**
 * A file sent where the application says: asked for its link (`publish`), its bytes sent raw to
 * it (`uploadTo`, client-framework) with the progress a screen draws and the signal that cancels
 * it. Answers what was published; a refusal is the transport's (`uploadRefusalOf` says it).
 *
 * Context: sincpro_framework takes no file inside a Command (#364): the bytes go to an upload id,
 * the same request whether they land on the service or on a bucket. One way in for every place a
 * person gives a file — a record's file field, a picture inside a rich text.
 */
export async function sendFile(
  transport: Transport,
  uploads: Uploads,
  file: File,
  about: UploadAbout,
  options: { signal: AbortSignal; onProgress?: (fraction: number) => void },
): Promise<Published> {
  const published = await uploads.publish(file, about, options.signal);
  const progress = options.onProgress;
  await uploadTo(transport, published.link, file, options.signal, {
    ...(progress === undefined
      ? {}
      : {
          onProgress: ({ loaded, total }: { loaded: number; total: number }) =>
            progress(total > 0 ? loaded / total : 1),
        }),
  });
  return published;
}

/** How much of a transfer went, as a person reads it: 0 to 100, whole. */
export const percentOf = (fraction: number): number =>
  Math.round(Math.min(1, Math.max(0, fraction)) * 100);

/** A size as a person reads it: «5 MB», «300 KB». */
function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

const problemIn = (error: unknown): Problem | null =>
  typeof error === "object" && error !== null && "problem" in error
    ? (error as { problem: Problem | null }).problem
    : null;

/** The link a file was sent to had ended: another one is asked for each time it is sent. */
const LINK_ENDED: ReadonlySet<string> = new Set([
  "PUBLICATION_EXPIRED",
  "PUBLICATION_USED_UP",
]);

/** Whether the SAME file is worth sending again. Yes when nobody answered — the network —, when
 *  the link had ended, and when the server says it may be tried again; not when it was refused:
 *  too large, of a type not taken, or not allowed there. */
export function isWorthSendingAgain(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  const problem = problemIn(error);
  if (problem === null && typeof status !== "number") return true;
  return LINK_ENDED.has(problem?.reason ?? "") || failureOf(error).retryable;
}

/**
 * What the service says of a file it did not take, in the copy table's words — by the problem's
 * `reason`, with what it disclosed (`max_bytes`, `allowed`) —; `undefined` for any other failure.
 * The service's own sentence is for a program: English, and in bytes.
 *
 *     fileRefusalOf(transportError)   -> "El archivo pesa más de 5 MB."
 */
export function fileRefusalOf(error: unknown): string | undefined {
  const copy = clientCopy().upload;
  const problem = problemIn(error);
  const said = problem?.extensions ?? {};
  switch (problem?.reason) {
    case "FILE_TOO_LARGE":
      return copy.tooLarge(
        typeof said["max_bytes"] === "number" ? sizeText(said["max_bytes"]) : null,
      );
    case "FILE_TYPE_NOT_ALLOWED":
      return copy.typeNotAllowed(
        Array.isArray(said["allowed"]) ? said["allowed"].map(String) : [],
      );
    case "FILE_EMPTY":
      return copy.empty;
    case "PUBLICATION_EXPIRED":
    case "PUBLICATION_USED_UP":
      return copy.expired;
    default:
      return undefined;
  }
}

/**
 * Why a file did not get there, as a person reads it: what the service did not take
 * (`fileRefusalOf`), what the application's own Command answered, or that it could not be sent.
 */
export function uploadRefusalOf(error: unknown): string {
  const { failed } = clientCopy().upload;
  // Refused by the application's own Command: its sentence says why better than ours.
  const ownWords = isWorthSendingAgain(error) ? undefined : problemIn(error)?.detail;
  return fileRefusalOf(error) ?? (ownWords || failed);
}
