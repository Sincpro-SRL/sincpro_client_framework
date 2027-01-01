import {
  type Entity,
  NEW_PARAM,
  type ResourceRef,
} from "@sincpro/client-framework/domains/entities/entrypoints";

/** The pages of the application that show one entity: what is left out, nothing offers to open. */
export type EntityPages = {
  entity: Entity;
  /** What its list is called: the crumb that leads back to it from a record. */
  name?: string;
  /** The path of its list: `"/dues"`. */
  list?: string;
  /** The path of one of its records, its key in `:id`: `"/dues/:id"`. */
  record?: string;
  /** The path of the form of a new one: `"/dues/new"`. */
  create?: string;
};

/**
 * The application's own router, told to the framework (`GlobalContext routes`): which page
 * shows what, where the person is and how to go somewhere. With it the screens open and leave by
 * the application's paths, with no workspace.
 *
 *     const navigate = useNavigate();                       // react-router's, or any other
 *     const { pathname, search } = useLocation();
 *     const routes: ApplicationRoutes = {
 *       pages: [{ entity: dues, name: "Dues", list: "/dues", record: "/dues/:id" }],
 *       path: pathname + search,
 *       navigate,
 *     };
 */
export type ApplicationRoutes = {
  pages: readonly EntityPages[];
  /** Where the person is, with its search: `/dues/c-7?from=…`. */
  path: string;
  /** Goes to a path; with `replace`, in place of the page on screen (a record just created). */
  navigate: (path: string, options?: { replace?: boolean }) => void;
  /** Leaves a record: «Cancel», or it was deleted. Without it, its list, when it has a page. */
  back?: () => void;
  /** The address of a path, for an application that lives under one (react-router's `basename`,
   *  a hash): what a link opened in another tab points at. Without it, the path. */
  hrefOf?: (path: string) => string;
  /** Whether something typed on screen is not stored, for the application to hold its router
   *  (`useBlocker`). Without it, the framework asks before it goes; the tab is always held. */
  onUnsaved?: (isUnsaved: boolean) => void;
  /** What the page shows, once it is read: «F-2026-0007». `null` when it is left. */
  onTitle?: (title: string | null) => void;
};

/** Where a record's key goes in its page's path. */
const KEY = ":id";

const partsOf = (path: string) => path.split("/").filter((part) => part !== "");

/** A key as it was written in a path; what a person mistyped there is read as it is. */
function readKey(written: string): string {
  try {
    return decodeURIComponent(written);
  } catch {
    return written;
  }
}

/** The key a path has where `pattern` says it goes; `undefined` when it is another page's. */
function keyIn(pattern: string, path: string): string | undefined {
  const expected = partsOf(pattern);
  const found = partsOf(path);
  if (expected.length !== found.length) return undefined;
  let key: string | undefined;
  for (const [at, part] of expected.entries()) {
    const own = found[at] ?? "";
    if (part === KEY) key = readKey(own);
    else if (part !== own) return undefined;
  }
  return key;
}

function isAt(page: string | undefined, path: string): boolean {
  return page !== undefined && partsOf(page).join("/") === partsOf(path).join("/");
}

/**
 * The path of what a reference names, with what it carries (a list's cut, the values a new record
 * starts with) in its search; `undefined` where no page shows it.
 *
 *     pathOfReference(pages, dues.ref("c-7"))                  ->  "/dues/c-7"
 *     pathOfReference(pages, dues.newRef({ member_id: "m-1" })) ->  "/dues/new?with=%7B%22member_id…"
 *     pathOfReference(pages, receipts.ref("r-1"))               ->  undefined
 */
export function pathOfReference(
  pages: readonly EntityPages[],
  ref: ResourceRef,
): string | undefined {
  const page = pages.find(
    ({ entity }) => entity.boundedContext === ref.domain && entity.kind === ref.kind,
  );
  const { [NEW_PARAM]: isNew, ...carried } = ref.params ?? {};
  const path =
    ref.id !== undefined
      ? page?.record?.replace(KEY, encodeURIComponent(ref.id))
      : isNew !== undefined
        ? page?.create
        : page?.list;
  if (path === undefined) return undefined;
  const search = new URLSearchParams(carried).toString();
  return search === "" ? path : `${path}?${search}`;
}

/**
 * What the page at `path` shows — a list, a new record or one of them —, with what its search
 * carries; `undefined` when it is a page of the application's that is none's.
 *
 *     referenceAtPath(pages, "/dues/c-7")   ->  dues.ref("c-7")
 *     referenceAtPath(pages, "/dues/new")   ->  dues.newRef()
 *     referenceAtPath(pages, "/about")      ->  undefined
 */
export function referenceAtPath(
  pages: readonly EntityPages[],
  path: string,
): ResourceRef | undefined {
  const [pathname = "", search = ""] = (path.split("#", 1)[0] ?? "").split("?", 2);
  const carried = Object.fromEntries(new URLSearchParams(search));
  const withCarried = (ref: ResourceRef): ResourceRef => {
    const params = { ...ref.params, ...carried };
    return Object.keys(params).length === 0 ? ref : { ...ref, params };
  };
  // A page with a path of its own before one with a key: `/dues/new` is nobody's record.
  for (const { entity, list, create } of pages) {
    if (isAt(create, pathname)) return withCarried(entity.newRef());
    if (isAt(list, pathname)) return withCarried(entity.ref());
  }
  for (const { entity, record } of pages) {
    const id = record === undefined ? undefined : keyIn(record, pathname);
    if (id !== undefined) return withCarried(entity.ref(id));
  }
  return undefined;
}

/**
 * The application's router as the screens ask it: one object while the application runs, that
 * answers with the routes it was given last. What a page keeps — the way back, a handler — never
 * points at an old one.
 */
export class ApplicationRouter {
  private routes: ApplicationRoutes;

  constructor(routes: ApplicationRoutes) {
    this.routes = routes;
  }

  follow(routes: ApplicationRoutes): void {
    this.routes = routes;
  }

  pathOf(ref: ResourceRef): string | undefined {
    return pathOfReference(this.routes.pages, ref);
  }

  hrefOf(ref: ResourceRef): string | undefined {
    const path = this.pathOf(ref);
    return path === undefined ? undefined : (this.routes.hrefOf?.(path) ?? path);
  }

  go(ref: ResourceRef, options?: { replace?: boolean }): void {
    const path = this.pathOf(ref);
    if (path === undefined)
      throw new Error(
        `No page of the application shows ${ref.domain}:${ref.kind}${ref.id === undefined ? "" : `/${ref.id}`}: say it in the \`pages\` of GlobalContext's \`routes\``,
      );
    this.routes.navigate(path, options);
  }

  /** The list of the entity a reference is about, when it has a page. */
  listOf(ref: ResourceRef): { ref: ResourceRef; name: string | undefined } | undefined {
    const list = { domain: ref.domain, kind: ref.kind };
    if (this.pathOf(list) === undefined) return undefined;
    const page = this.routes.pages.find(
      ({ entity }) => entity.boundedContext === ref.domain && entity.kind === ref.kind,
    );
    return { ref: list, name: page?.name };
  }

  /** Leaves what is on screen: the application's own way back, else its list. */
  leave(from: ResourceRef): void {
    const { back } = this.routes;
    const list = this.listOf(from);
    if (back !== undefined) back();
    else if (list !== undefined) this.go(list.ref);
  }

  /** Whether the application holds its router by itself while something is not stored. */
  get holdsUnsaved(): boolean {
    return this.routes.onUnsaved !== undefined;
  }

  sayUnsaved(isUnsaved: boolean): void {
    this.routes.onUnsaved?.(isUnsaved);
  }

  sayTitle(title: string | null): void {
    this.routes.onTitle?.(title);
  }
}
