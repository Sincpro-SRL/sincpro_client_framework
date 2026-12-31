/**
 * What one bounded context adds to a place another one opened.
 *
 *     // whoever owns the place says what goes in it
 *     export const homePiece = extensionPoint<{ View: ComponentType }>("portal.home");
 *
 *     // another bounded context adds to it — the owner never imports it
 *     homePiece.add({ id: "billing.dues", after: "members.greeting", View: Dues })
 *
 * Context: a screen that shows what other contexts know had to import each of them, and they
 * imported it back for its entity: in an application in production, three contexts ended up
 * importing one another. Here the arrow goes one way: who adds knows the place, the place knows
 * nobody. It is data — nothing registers itself on import — because what an application is made
 * of is read where it is put together (`UserWorkspace modules`), and what is not on that
 * list is not there.
 *
 * The place is a typed value, not a name to look up: what it takes is checked where it is added.
 */
export type ExtensionPoint<T extends object> = {
  /** What tells one place from another: two points with the same key are the same place. */
  readonly key: string;
  /** One thing for this place. It does nothing by itself: it is given to the application. */
  add: (piece: Piece<T>) => Addition;
};

/** Where one piece goes among the others added to the same place: beside the one it names, or
 *  in the order it was given. Before one or after one, never both. */
export type Placement =
  | { before?: string | undefined; after?: undefined }
  | { before?: undefined; after?: string | undefined };

/** One thing added to a place: what the place takes, its name and where it goes. */
export type Piece<T extends object> = T & {
  /** Unique in its place, and by custom its bounded context's name first: `billing.dues`. */
  id: string;
} & Placement;

/** A piece on its way to its place, as an application is given it. */
export type Addition = {
  /** The place it goes to (`ExtensionPoint.key`). */
  readonly point: string;
  readonly piece: Piece<object>;
};

/** Opens a place other bounded contexts add to. `T` is what it takes. */
export function extensionPoint<T extends object>(key: string): ExtensionPoint<T> {
  return { key, add: (piece) => ({ point: key, piece }) };
}

/**
 * The additions of several lists as one. The same addition given twice is one — an application
 * may be handed the same bounded context by two ways —; two pieces with one name in one place
 * are a mistake nobody would see, so it is an error.
 */
export function joinedAdditions(
  ...lists: readonly (readonly Addition[])[]
): readonly Addition[] {
  const all = [...new Set(lists.flat())];
  const taken = new Set<string>();
  for (const { point, piece } of all) {
    const name = `${point}\u0000${piece.id}`;
    if (taken.has(name))
      throw new Error(
        `"${piece.id}" is added twice to "${point}": each piece has its own id.`,
      );
    taken.add(name);
  }
  return all;
}

/**
 * What was added to one place, in the order it is drawn.
 *
 * 1. A piece that names no other keeps the order it was given in.
 * 2. One that names another goes beside it, wherever each was given; several after the same one
 *    keep their own order.
 * 3. One that names a piece that is not there goes in the order it was given: the bounded context
 *    that brings it may not be installed, and the rest still makes sense.
 * Final: two that name each other are drawn once, the first given in front.
 */
export function addedTo<T extends object>(
  point: Pick<ExtensionPoint<T>, "key">,
  additions: readonly Addition[],
): readonly Piece<T>[] {
  const pieces = additions.filter((one) => one.point === point.key).map((one) => one.piece);
  const known = new Set(pieces.map((one) => one.id));
  const beside = (one: Piece<T>) => {
    const other = one.before ?? one.after;
    return other !== undefined && other !== one.id && known.has(other) ? other : undefined;
  };
  const placed = new Set<string>();
  const inOrder: Piece<T>[] = [];
  const place = (piece: Piece<T>) => {
    if (placed.has(piece.id)) return;
    placed.add(piece.id);
    const near = pieces.filter((one) => beside(one) === piece.id);
    near.filter((one) => one.before !== undefined).forEach(place);
    inOrder.push(piece);
    near.filter((one) => one.before === undefined).forEach(place);
  };
  pieces.filter((one) => beside(one) === undefined).forEach(place);
  // What is left names each other in a circle.
  pieces.forEach(place);
  return inOrder;
}

/**
 * The pieces whose neighbour is not there though the bounded context it is named after is: a
 * name misspelt, or a piece that was renamed. One whose context is not installed is not a mistake.
 */
export function withoutNeighbour(
  additions: readonly Addition[],
  installed: readonly string[],
): readonly { point: string; id: string; neighbour: string }[] {
  return additions.flatMap(({ point, piece }) => {
    const neighbour = piece.before ?? piece.after;
    if (neighbour === undefined) return [];
    const there = additions.some((one) => one.point === point && one.piece.id === neighbour);
    const expected = installed.some((name) => neighbour.startsWith(`${name}.`));
    return there || !expected ? [] : [{ point, id: piece.id, neighbour }];
  });
}
