import type {
  Draft,
  UseCaseCall,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import { notRead } from "@sincpro/client-framework/domains/queries/entrypoints/internal";
import type { RecordDefinition } from "@sincpro/client-framework/domains/records/domain/definition";
import { readRecord } from "@sincpro/client-framework/domains/records/services/asking";
import { screensOperations } from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord, Meta } from "@sincpro/criteria";

/**
 * One record and its structure, as the server that renders a page read it: what
 * `useRecord(definition, id, { initial })` starts from — `readRecordOnServer`'s answer.
 *
 * Context: plain JSON, as everything that crosses from the server to the browser. It says what
 * it was read FOR — the definition's key and the record's id — because a screen must never show it
 * under another: `useRecord` takes it only when it opens that same record. A definition of the
 * application's own says its `key`, or has one in each process.
 */
export type RecordRead<T> = {
  /** The key of the definition it was read with. */
  key: string;
  /** The record's key it was read for — `""` for a record that does not exist yet. */
  id: string;
  /** The record as the server answered it — `null` for a new one: the screen starts it from
   *  its structure's defaults (and what it is told to start with), as in the browser. */
  record: T | null;
  /** Its structure, when whoever answered said it. */
  meta: Meta | null;
  /** What the caller kept of an edit between requests (sincpro_framework's `Drafts`). */
  draft: Draft | null;
};

/**
 * One record and its structure, read on the server that renders the page — the same question
 * `useRecord` asks in the browser, of whoever answers it —, so its screen arrives FILLED in the HTML,
 * not as a skeleton, and the browser does not ask again on mount.
 *
 *     // a route's loader or a Server Component — plain logic, no screen loaded
 *     const initial = await readRecordOnServer(invoice, params.id, { operations, meta });
 *     return <InvoicePage id={params.id} initial={initial} />;
 *
 *     // the page, rendered there and hydrated in the browser
 *     const record = useRecord(invoice, id, { initial });
 *
 * With `""`, a new one, nothing is read: it starts from its structure (`meta`).
 *
 * Context: a server's operation is asked through the screens' use case (`screensOperations`), as
 * `useRecord` and `readFirstPage` do — traced like the browser's reads, with the process's context —
 * and the answer is plain JSON (`RecordRead`): a Client Component is handed data, never instances.
 * A read that fails never refuses the page, as `prefetchQueries`: it answers `undefined` and one
 * WARN line on the process's log — `what` (the record's name when not given), the failure's type and
 * kind, and never a refusal's message (a 404, a permission) —, the page is drawn without it and the
 * browser reads the record on mount, as a single-page application does. A read the caller aborted
 * (`signal`: nobody waits for the page any more) answers `undefined` without a line.
 *
 * Plain logic, with no React: a route's loader, a Server Component and a script import it from
 * `@sincpro/client-framework/records` without loading any screen.
 */
export async function readRecordOnServer<T extends AnyRecord>(
  definition: RecordDefinition<T>,
  id: string,
  { what, ...call }: UseCaseCall & { what?: string } = {},
): Promise<RecordRead<T> | undefined> {
  const { key, name } = definition;
  const { operations, meta = null } = call;
  // Nothing to read but the structure: the screen starts a new record from it.
  if (id === "") return plain<T>({ key, id, record: null, meta, draft: null });
  try {
    const {
      record,
      meta: answered,
      draft,
    } = await readRecord<T>(definition, id, {
      ...call,
      ...(operations === undefined ? {} : { operations: screensOperations(operations) }),
    });
    return plain({ key, id, record, meta: answered, draft });
  } catch (error) {
    if (call.signal?.aborted !== true) notRead(what ?? name ?? key, error);
    return undefined;
  }
}

/** Written and read back as JSON: what a server hands a page crosses that way. */
function plain<T>(read: RecordRead<T>): RecordRead<T> {
  return JSON.parse(JSON.stringify(read)) as RecordRead<T>;
}
