import {
  type CollectionDefinition,
  type CollectionOpening,
  isCollectionDefinition,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import { openingOf } from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import type {
  Entity,
  ListedEntity,
} from "@sincpro/client-framework/domains/entities/domain/entity";
import type { ResourceRef } from "@sincpro/client-framework/domains/entities/domain/references";
import {
  clientCopy,
  type FieldName,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { type Archived, type Criteria, type Filter, merge } from "@sincpro/criteria";

/**
 * What a chooser of SEVERAL is asked: the entity's list opened to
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

/** A cut offered by name in the search bar: «sólo pagadas», «vencidas». */
export type NamedFilter<T> = {
  id: string;
  label: string;
  /** What it keeps: `["state", "=", "paid"]`, or several put together (`selection.any`). */
  selection: Filter<T>;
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
   * itself, on or off in one press. The panel's filters are found
   * by those who open it, and most never do — mark the two or three a screen lives on.
   */
  quick?: boolean;
};

/** What a named list shows of its entity: its words, its columns, its cuts. */
export type ListLook<T extends object> = {
  /** Unique within its entity: `"por-cobrar"`. */
  readonly id: string;
  readonly title: string;
  readonly description?: string | undefined;
  /** The fields shown, in order. */
  readonly columns?: readonly FieldName<T>[] | undefined;
  /** The view its records open in (`defineView`): the list of what is to be posted, each one as
   *  its journal entry. Without it, the entity's own. */
  readonly opens?: { ref(id: string): ResourceRef } | undefined;
  /** The cuts it offers by name in the search bar. */
  readonly filters?: readonly NamedFilter<T>[] | undefined;
  /** The fields the search bar offers to look a typed text up in, in order — «Buscar Nombres:
   *  Excel». Without it, the ones the search template names, else its display. */
  readonly facets?: readonly FieldName<T>[] | undefined;
  /** The faces it offers, the first one shown. */
  readonly views?:
    | readonly (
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
      )[]
    | undefined;
  /** The fields «Group by» offers, in this order — among those the model lets split the set. */
  readonly groupable?: readonly string[] | undefined;
  /** The entity's trash (`trashOf`): each row offers «Restore» when its record says who does it. */
  readonly trash?: boolean | undefined;
};

/** What `defineList` is told of a list: its look, and how it opens. */
export type ListSpec<T extends object> = ListLook<T> & CollectionOpening<T>;

/**
 * A named list, as `defineList` makes it: its entity's collection under a fixed cut, with a title,
 * columns, filters, facets and views of its own. It is a collection: `useCollection(unpaid)`.
 */
export type ListDefinition<T extends object = object> = CollectionDefinition<T> &
  ListLook<T> & {
    readonly entity: ListedEntity<T>;
    /** Where the workspace opens it: a kind of its own, so ⌘K can offer it by name. */
    ref(): ResourceRef;
  };

/**
 * A named way of looking at an entity: «Por cobrar», «Borradores», «Mis tickets».
 *
 * Context: an ERP rarely shows ONE list of invoices. It shows the invoices to collect, the
 * drafts, the overdue ones — the same entity under a fixed cut, each with its own columns,
 * its own named filters and maybe its own grouping (Odoo's window actions with a `domain`).
 * Written by hand, each of those is a screen repeating the same options. Declared once, it is
 * data: `useCollection(list)` reads it, and whoever draws lists takes its columns, its filters and
 * its title.
 *
 * `criteria` is the cut: always asked, ANDed under whatever is searched, filtered or grouped,
 * and never in the search bar — a person cannot remove the «por cobrar» of «Por cobrar». It is
 * a convenience of the screen, not protection: the server answers whatever it allows.
 *
 *     export const porCobrar = defineList(facturas, {
 *       id: "por-cobrar",
 *       title: "Por cobrar",
 *       criteria: criteria<Factura>().selection(["state", "=", "posted"]),
 *       order: "-due_date",
 *       columns: ["number", "customer", "due_date", "amount_total"],
 *       filters: [{ id: "vencidas", label: "Vencidas", selection: ["due_date", "<", hoy] }],
 *     });
 */
export function defineList<T extends object>(
  entity: ListedEntity<T>,
  spec: ListSpec<T>,
): ListDefinition<T> {
  const { criteria, order, groupBy, open, groupOrder, tree, ...look } = spec;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(look.id))
    throw new Error(`list id "${look.id}" is not kebab-case: it becomes a workspace kind`);
  const { collection, boundedContext: domain } = entity;
  const kind = `${entity.kind}-${look.id}`;
  const always = collection.opening;
  const own = openingOf<T>({ criteria, order, groupBy, open, groupOrder, tree });
  return {
    ...collection,
    ...look,
    entity,
    key: `${domain}:${kind}`,
    cutOf: collection.key,
    opening: {
      criteria: cutOf(always.criteria, own.criteria),
      order: order === undefined ? always.order : own.order,
      groupBy: groupBy === undefined ? always.groupBy : own.groupBy,
      open: open === undefined ? always.open : own.open,
      groupOrder: groupOrder === undefined ? always.groupOrder : own.groupOrder,
      tree: tree === undefined ? always.tree : own.tree,
    },
    ref: () => ({ domain, kind }),
  };
}

/** What the collection always asks, and what the list does: both. */
function cutOf(always: Criteria | undefined, own: Criteria | undefined) {
  return always === undefined || own === undefined ? (own ?? always) : merge(always, own);
}

/** Whether a collection is a named list. */
export function isList<T extends object>(
  given: CollectionDefinition<T> | Entity<T>,
): given is ListDefinition<T> {
  return isCollectionDefinition(given) && "entity" in given && "title" in given;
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
export function listChooserRef<T extends object>(
  list: ListDefinition<T>,
  query?: string,
  scope?: Filter,
  archived?: Archived,
): ResourceRef {
  return { ...list.entity.chooserRef(query, scope, archived), kind: list.ref().kind };
}

/**
 * An entity's trash, as a named list: its archived records (sincpro_framework's `Archive`,
 * `ArchivableMixin`), each row offering «Restore» when its record says who restores it.
 *
 *     listView(trashOf(banners))            // «Papelera» in the workspace and ⌘K
 *
 * Context: every other reading leaves an archived record out (a read by identity finds one).
 * The trash is the entity's own search asking `archived: "only"` (sincpro_framework 3.52,
 * @sincpro/criteria 2.8) — never a route of its own, and the server still decides what comes
 * back. A search, a filter or an order the screen adds keeps it: `merge` keeps the cut's
 * `archived`.
 */
export function trashOf<T extends object>(
  entity: ListedEntity<T>,
  options: { title?: string } = {},
): ListDefinition<T> {
  return defineList(entity, {
    id: "trash",
    title: options.title ?? clientCopy().list.trash,
    criteria: { archived: "only" },
    trash: true,
  });
}
