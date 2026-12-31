import type {
  Entity,
  OperationTransport,
  ResourceRef,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import type { FieldName } from "@sincpro/client-framework/domains/fields/entrypoints";
import { clientCopy } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  readPage,
  screensOperations,
} from "@sincpro/client-framework/domains/server/entrypoints";
import {
  type AnyRecord,
  type Archived,
  type Criteria,
  type Expression,
  type Grain,
  merge,
  type Meta,
  type Page,
  type Sort,
} from "@sincpro/criteria";

/**
 * What a chooser of SEVERAL is asked (composer's `pick` `question`): the entity's list opened to
 * choose many answers a `Selection` — what was ticked, or every record its question matches —
 * instead of the one record a row press answers.
 *
 *     api.pick<Selection>(entity.chooserRef(query, scope), add, { question: CHOOSE_MANY })
 */
export const CHOOSE_MANY = Object.freeze({ many: true as const });

/** Whether a chooser was asked for several (`CHOOSE_MANY`). */
export function choosesMany(question: unknown): boolean {
  return (
    typeof question === "object" &&
    question !== null &&
    (question as { many?: unknown }).many === true
  );
}

/**
 * A named list, as `defineList` makes it: its entity under a fixed scope, with its own columns,
 * filters, facets and views.
 */
export type ListDefinition<T extends AnyRecord = AnyRecord> = {
  entity: Entity<T>;
  /** Unique within its entity: `"por-cobrar"`. */
  id: string;
  /** `domain:kind-id` — how the workspace and the definitions store refer to it. */
  key: string;
  /** Where the workspace opens it: a kind of its own, so ⌘K can offer it by name. */
  ref: () => ResourceRef;
  title: string;
  description?: string;
  /** The fixed cut, ANDed under everything a person searches or filters. */
  scope?: Criteria<T>;
  /** The order it opens in, before anyone clicks a header. */
  order?: Sort;
  /** The fields shown, in order. */
  columns?: readonly FieldName<T>[];
  /** The view its records open in (`defineView`): the list of what is to be posted, each one as
   *  its journal entry. Without it, the entity's own. */
  opens?: { ref(id: string): ResourceRef };
  /** The cuts it offers by name in the search bar. */
  filters?: readonly NamedFilter<T>[];
  /** The fields the search bar offers to look a typed text up in, in order — «Buscar Nombres:
   *  Excel». Without it, the ones the entity's search template names, else its display. */
  facets?: readonly FieldName<T>[];
  /** The faces it offers, the first one shown. */
  views?: readonly (
    | "table"
    | "rows"
    | "board"
    | "tiles"
    | "sheet"
    | "pivot"
    | "queue"
    | "compare"
    | "review"
    | "calendar"
    | "gantt"
    | "timeline"
    | "map"
    | "plan"
  )[];
  /** Grouped from the start — the server counts the groups. */
  groupBy?: readonly GroupLevel<T>[];
  /**
   * How many groups of `groupBy`'s first level start open — each reading ONE page of what it
   * holds, so the ceiling stays. Without it every group starts closed: right for a million rows,
   * wrong for a directory of six bodies.
   */
  open?: number;
  /**
   * The order the groups come in (criteria's `grouping.order`): by a level's field, by a figure
   * the list adds up, or by `count`. A sort that names none of them for a level is left out of
   * that level's question — the server would refuse it. Without it, by the group's value.
   */
  groupOrder?: readonly Sort<T>[];
  /** The fields «Group by» offers, in this order — among those the model lets split the set. */
  groupable?: readonly string[];
  /** Its records hang from one another — accounts, places, categories —: the table opens each
   *  one in place, and a search, a filter or a grouping reads them flat. */
  tree?: string | ListTree;
  /** The entity's trash (`trashOf`): each row offers «Restore» when the entity declares it. */
  trash?: boolean;
};

/** A cut offered by name in the search bar: «sólo pagadas», «vencidas». */
export type NamedFilter<T> = {
  id: string;
  label: string;
  /** What it keeps, as criteria's `selection`. */
  selection: Expression<T>;
  /**
   * The cuts of one question share a group — «Pedidos», «Trabajando», «Terminados» are values of
   * the same status. Odoo's rule: set together, the filters of a group ADD UP (one chip, «Pedidos
   * o Trabajando»); a group and anything else narrow each other. The panel lists each group
   * apart, in the order declared. Without it, a filter narrows everything else.
   *
   *     { id: "running", label: "Trabajando", group: "status", selection: … }
   */
  group?: string;
  /**
   * A cut people reach for every day: besides the panel, the bar draws it as a pill under
   * itself, on or off in one press (web-ui's `MenuOption.quick`). The panel's filters are found
   * by those who open it, and most never do — mark the two or three a screen lives on.
   */
  quick?: boolean;
};

/**
 * The records of a list that hang from one another — accounts, places, categories, the parts of
 * an assembly: the field that names the one above, and the one that says a record holds others.
 *
 * `parent` is the key of the record above, empty on the first level. `holds` is a field the
 * SERVER keeps — a count of what hangs from it, or whether anything does —: without it every
 * record offers to open, and one that holds nothing says so by opening on nothing.
 */
export type ListTree = { parent: string; holds?: string };

/** What was given as a tree, whole: `"parent_id"` is `{ parent: "parent_id" }`. */
export function treeOf(given: string | ListTree | false | undefined): ListTree | undefined {
  if (given === false) return undefined;
  return typeof given === "string" ? { parent: given } : given;
}

/** The records of the first level of a question: those that hang from none. */
export function firstLevelOf<T extends AnyRecord>(
  question: Criteria<T>,
  tree: ListTree,
): Criteria<T> {
  return merge<T>(question, {
    selection: { field: tree.parent, operator: "is null", value: true } as Expression<T>,
  });
}

/** What hangs from ONE record of a question, in its order: a page of them, counted. */
export function branchQuestion<T extends AnyRecord>(
  question: Criteria<T>,
  tree: ListTree,
  above: string,
  limit: number,
): Criteria<T> {
  const { pagination: _page, ...asked } = question;
  return {
    ...merge<T>(asked, {
      selection: { field: tree.parent, operator: "=", value: above } as Expression<T>,
    }),
    // How many hang from it is what says there are more: a list that counts nothing does here.
    ...(asked.count === "none" ? { count: "capped" } : {}),
    pagination: { limit },
  };
}

/** One level of a grouping: by which field, and by which cut of time when it is a date. */
export type GroupLevel<T = AnyRecord> = { field: FieldName<T>; grain?: Grain };

/**
 * What `defineList` is told of a list: everything but its entity and what is made from its id.
 */
export type ListSpec<T extends AnyRecord> = Omit<ListDefinition<T>, "entity" | "key" | "ref">;

/**
 * A named way of looking at an entity: «Por cobrar», «Borradores», «Mis tickets».
 *
 * Context: an ERP rarely shows ONE list of invoices. It shows the invoices to collect, the
 * drafts, the overdue ones — the same entity under a fixed cut, each with its own columns,
 * its own named filters and maybe its own grouping (Odoo's window actions with a `domain`).
 * Written by hand, each of those is a screen repeating `useListing` options and `EntityList`
 * props. Declared once, it is data: `useListing(list)` reads it, `EntityList` draws it,
 * `listView(list)` opens it in the workspace with its own «Go to».
 *
 * The SCOPE is the cut: always asked, ANDed under whatever is searched, filtered or grouped,
 * and never in the search bar — a person cannot remove the «por cobrar» of «Por cobrar». It is
 * a convenience of the screen, not protection: the server answers whatever it allows.
 *
 *     export const porCobrar = defineList(facturas, {
 *       id: "por-cobrar",
 *       title: "Por cobrar",
 *       scope: { selection: { field: "state", operator: "=", value: "posted" } },
 *       columns: ["number", "customer", "due_date", "amount_total"],
 *       filters: [{ id: "vencidas", label: "Vencidas", selection: … }],
 *     });
 */
export function defineList<T extends AnyRecord>(
  entity: Entity<T>,
  spec: ListSpec<T>,
): ListDefinition<T> {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(spec.id))
    throw new Error(`list id "${spec.id}" is not kebab-case: it becomes a workspace kind`);
  const kind = `${entity.kind}-${spec.id}`;
  return {
    ...spec,
    entity,
    key: `${entity.domain}:${kind}`,
    ref: () => ({ domain: entity.domain, kind }),
  };
}

/**
 * The reference that opens a named list to choose from — its own view (`listView`), searched on
 * what was typed and under the picker's cut, as `entity.chooserRef` opens the entity's list.
 *
 *     listChooserRef(activeCustomers, "glo")   ->  { domain: "sales", kind: "customer-active",
 *                                                     params: { pick, q: "glo" } }
 *
 * Context: the workspace opens a reference, never a definition, and a named list is a view of
 * its own kind (`entity.kind-id`). Opened under the entity's kind, a picker over «active
 * customers» chose in the entity's list: its cut travelled, its columns, filters, facets, title
 * and the screen the application wrote for it did not. The reference says the same as the
 * entity's chooser — `pick`, the text, the cut, `archived` — under the list's kind.
 */
export function listChooserRef<T extends AnyRecord>(
  list: ListDefinition<T>,
  query?: string,
  scope?: Expression,
  archived?: Archived,
): ResourceRef {
  return { ...list.entity.chooserRef(query, scope, archived), kind: list.ref().kind };
}

/**
 * The named list a picker chooses from, as any chooser takes it — or `undefined` for a bare
 * entity.
 *
 * Context: a chooser (`RecordOpening.choose`) serves every entity, so it takes a list of ANY
 * record; a `ListDefinition<Customer>` is not one to TypeScript only because its scope's
 * conditions name `Customer`'s fields. The chooser reads its kind and hands it to the workspace,
 * never its conditions, so the widening is safe — and written once, here.
 */
export function namedListOf<T extends AnyRecord>(
  given: Entity<T> | ListDefinition<T>,
): ListDefinition | undefined {
  return isList(given) ? (given as ListDefinition) : undefined;
}

/** Whether what `useListing` was handed is a list definition rather than a bare entity. */
export function isList<T extends AnyRecord>(
  given: Entity<T> | ListDefinition<T>,
): given is ListDefinition<T> {
  return "entity" in given && "title" in given;
}

/** The criteria a definition always asks: its scope, in its order. */
export function scopeOf<T extends AnyRecord>(list: ListDefinition<T>): Criteria<T> {
  return {
    ...list.scope,
    ...(list.order === undefined ? {} : { order: [list.order] }),
  };
}

/** What a listing's first page depends on, besides the entity or the named list. */
export type ListingQuestion<T> = {
  /** What its search takes beside the criteria — the record it lives under:
   *  `{ tenant_id: "acme" }`. */
  params?: Readonly<Record<string, string>>;
  /** What the listing always asks — a scope. Search, filter and order AND it. */
  criteria?: Criteria<T>;
  /** Rows per page. 50 by default; the server's own default too. */
  pageSize?: number;
  /** The records hang from one another: the page is of the first level (`ListTree`). `false`
   *  reads a named list that says so flat. */
  tree?: string | ListTree | false;
};

/**
 * The entity, the input and the criteria of a listing's first page: the named list's scope, a
 * screen's cut and the caller's criteria ANDed, the page size set.
 *
 *     listingAsk(porCobrar, { pageSize: 25 })
 *       → { entity: facturas, input: {}, criteria: { selection: state = posted, pagination: { limit: 25 } } }
 *
 * Context: `useListing` asks it on mount and `readListing` asks it on a server, so a page read
 * there is the very page the screen would have asked for, and hydrating it reads nothing twice.
 */
export function listingAsk<T extends AnyRecord>(
  given: Entity<T> | ListDefinition<T>,
  own: ListingQuestion<T> = {},
  cut?: Criteria<T>,
): { entity: Entity<T>; input: Readonly<Record<string, string>>; criteria: Criteria<T> } {
  const definition = isList(given) ? given : undefined;
  const entity = definition?.entity ?? (given as Entity<T>);
  const parts: Criteria<T>[] = [
    ...(definition === undefined ? [] : [scopeOf(definition)]),
    ...(cut === undefined ? [] : [cut]),
    ...(own.criteria === undefined ? [] : [own.criteria]),
  ];
  const asked =
    parts.length === 0 ? undefined : parts.reduce((all, one) => merge<T>(all, one));
  const size = own.pageSize ?? asked?.pagination?.limit ?? 50;
  return {
    entity,
    input: own.params ?? {},
    criteria: { ...asked, pagination: { ...asked?.pagination, limit: size } },
  };
}

/**
 * A listing's first page, read outside React — on the server that renders the screen, in a
 * route's loader —, through the same operations the `GlobalContext` is given, with its
 * model's definition when the caller has it (`metasOf(contract)[entity.key]`). Handed to
 * `useListing(list, { ...own, page })`, the screen starts from it and asks nothing on mount.
 *
 *     // the loader, on the server
 *     const page = await readListing(operations, misPagos, { criteria: delColegiado });
 *     // the screen, rendered there and hydrated in the browser
 *     const listing = useListing(misPagos, { criteria: delColegiado, page });
 *
 * A chooser's cut (`ListScopeProvider`) lives in the screen and is not read here: a listing
 * under one is asked with it by the screen, as a SPA does.
 */
export function readListing<T extends AnyRecord>(
  transport: OperationTransport,
  given: Entity<T> | ListDefinition<T>,
  own: ListingQuestion<T> = {},
  options: { signal?: AbortSignal; meta?: Meta | null } = {},
): Promise<Page<T>> {
  const { entity, input, criteria } = listingAsk(given, own);
  const named = isList(given) ? given : undefined;
  // One that opens grouped is read flat: its groups hold every level (`useListing`).
  const tree =
    (named?.groupBy ?? []).length > 0 ? undefined : treeOf(own.tree ?? named?.tree);
  const asked = tree === undefined ? criteria : firstLevelOf(criteria, tree);
  return readPage<T>(screensOperations(transport), entity, asked, {
    input,
    meta: options.meta ?? null,
    signal: options.signal,
  });
}

/**
 * An entity's trash, as a named list: its archived records (sincpro_framework's `Archive`,
 * `ArchivableMixin`), each row offering «Restore» when the entity declares `restore`.
 *
 *     listView(trashOf(banners))            // «Papelera» in the workspace and ⌘K
 *
 * Context: every other reading leaves an archived record out (a read by identity finds one).
 * The trash is the entity's own search asking `archived: "only"` (sincpro_framework 3.52,
 * @sincpro/criteria 2.8) — never a route of its own, and the server still decides what comes
 * back. A search, a filter or an order the screen adds keeps it: `merge` keeps the scope's
 * `archived`.
 */
export function trashOf<T extends AnyRecord>(
  entity: Entity<T>,
  options: { title?: string } = {},
): ListDefinition<T> {
  return {
    ...defineList(entity, {
      id: "trash",
      title: options.title ?? clientCopy().list.trash,
      scope: { archived: "only" },
    }),
    trash: true,
  };
}
