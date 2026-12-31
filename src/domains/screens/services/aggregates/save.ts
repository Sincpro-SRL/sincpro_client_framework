import type {
  AnyReading,
  Pointers,
} from "@sincpro/client-framework/domains/screens/services/aggregates/declaration";

/** The aggregates of a screen as a save sees them: each one as it is on screen when its turn comes,
 *  not as it was when the save was asked for — the first one stored changes the others. */
export type AggregatesOnScreen = {
  /** One of them, by its name or its block. */
  at: (key: string) => AnyReading | undefined;
  /** The ones that hold something unsaved, in the order they are stored. */
  pending: () => readonly string[];
  /** What a new one takes from the others; `null` for a block's, which takes nothing. */
  pointers: (key: string) => Pointers | null;
  /** The screen is about another record since the save was asked for. */
  isAnother: () => boolean;
  /** Resolves once `isOver`, looked at after every draw; `false` when the screen is gone. */
  until: (isOver: () => boolean) => Promise<boolean>;
};

/** What a save left, by the name or the block of each one: they are drawn as they are now. */
export type Left = {
  isComplete: boolean;
  saved: readonly string[];
  refused: string | null;
  failure: unknown;
};

/** One use case of the backend for all of them: `undefined` is how it says it was refused. */
export type StoreTogether = () => Promise<NonNullable<unknown> | null | undefined>;

/** A create that answered no identity: the ones that point at it cannot be stored. */
export class CreatedWithoutIdentity extends Error {
  constructor(
    aggregate: string,
    keyless: string,
    readonly left: Left,
  ) {
    super(
      `useAggregates: "${aggregate}" points at "${keyless}", whose create answered no identity.`,
    );
  }
}

/** Stores what is unsaved. Nothing travels while a required field of any of them is empty. */
export async function storeAll(
  screen: AggregatesOnScreen,
  together: StoreTogether | undefined,
): Promise<Left> {
  const keys = screen.pending();
  const lacking = keys.find((key) => (screen.at(key)?.edit.missing.length ?? 0) > 0);
  if (lacking !== undefined)
    return { isComplete: false, saved: [], refused: lacking, failure: null };
  return together === undefined || keys.length === 0
    ? storeEach(screen, keys)
    : storeTogether(screen, together, keys);
}

/** One after the other, each after the ones it points at, until one is refused. */
async function storeEach(
  { at, pending, pointers, isAnother, until }: AggregatesOnScreen,
  keys: readonly string[],
): Promise<Left> {
  const saved: string[] = [];
  const stopped = (refused: string | null): Left => ({
    isComplete: false,
    saved,
    refused,
    failure: null,
  });
  for (const key of keys) {
    // Read off the one just stored, it may be on its way again.
    const isSettled = () => isAnother() || at(key)?.status !== "loading";
    if (!(await until(isSettled)) || isAnother()) return stopped(null);
    const reading = at(key);
    // Its block left the screen meanwhile, and took what was typed with it.
    if (reading === undefined || reading.status === "absent") continue;
    if (reading.status !== "ready") return stopped(key);
    // Discarded meanwhile: there is nothing of it to store.
    if (!pending().includes(key)) continue;
    const taken = pointers(key);
    if (taken !== null) {
      const keyless = [...taken.pointsAt].find((one) => at(one)?.isNew === true);
      if (keyless !== undefined) throw new CreatedWithoutIdentity(key, keyless, stopped(key));
      for (const [field, value] of Object.entries(taken.values))
        reading.edit.set(field, value);
    }
    const isStored = await reading.edit.save();
    if (isAnother()) return stopped(null);
    if (!isStored) return stopped(key);
    // Created, it has its key once it is on screen: the ones after it take it from there.
    const isOnScreen = () => {
      const one = at(key);
      return (
        isAnother() ||
        one === undefined ||
        (!one.isNew && one.status !== "loading") ||
        one.edit.created !== null
      );
    };
    if (reading.isNew && !(await until(isOnScreen))) return stopped(null);
    saved.push(key);
  }
  return { isComplete: true, saved, refused: null, failure: null };
}

/** All by one use case of the backend: what was typed is let go once each is read again. */
async function storeTogether(
  { at, isAnother, until }: AggregatesOnScreen,
  store: StoreTogether,
  keys: readonly string[],
): Promise<Left> {
  const typed = new Map(keys.map((key) => [key, at(key)]));
  const refused = { isComplete: false, saved: [], refused: null };
  try {
    const answer = await store();
    if (answer === undefined) return { ...refused, failure: null };
  } catch (failure) {
    return { ...refused, failure };
  }
  if (isAnother()) return { ...refused, failure: null };
  for (const key of keys) at(key)?.reload();
  const isReadAgain = (key: string) => {
    const one = at(key);
    return (
      isAnother() ||
      one?.status !== "ready" ||
      one.isNew ||
      one.record !== typed.get(key)?.record
    );
  };
  const isRead = await until(() => keys.every(isReadAgain));
  if (!isRead || isAnother()) return { ...refused, failure: null };
  for (const key of keys) {
    const { edit } = at(key) ?? {};
    // Typed while it was being stored, it is of the next save.
    if (JSON.stringify(edit?.changed) === JSON.stringify(typed.get(key)?.edit.changed))
      edit?.discard();
  }
  return { isComplete: true, saved: keys, refused: null, failure: null };
}
