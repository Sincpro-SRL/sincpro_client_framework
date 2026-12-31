"use client";

import {
  ApplicationRouter,
  type ApplicationRoutes,
  referenceAtPath,
} from "@sincpro/client-framework/domains/composition/entrypoints";
import {
  archivedOfRef,
  type ResourceRef,
  scopeOfRef,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { ListScopeProvider } from "@sincpro/client-framework/domains/screens/infrastructure/scope";
import {
  createContext,
  type ReactNode,
  useContext,
  useInsertionEffect,
  useMemo,
  useState,
} from "react";

/** The page of the application a screen is drawn on. */
export type PageOnScreen = {
  path: string;
  /** What it shows; `undefined` on a page of the application's that is no entity's. */
  resource: ResourceRef | undefined;
  router: ApplicationRouter;
};

const Page = createContext<PageOnScreen | null>(null);

/**
 * The application's routes for everything under it (`GlobalContext routes`): which page is on
 * screen, and the cut its list was opened under (`entity.listRef`), as a view of the workspace
 * has it.
 */
export function ApplicationRoutesProvider({
  routes,
  children,
}: {
  routes: ApplicationRoutes;
  children: ReactNode;
}) {
  const [router] = useState(() => new ApplicationRouter(routes));
  useInsertionEffect(() => router.follow(routes));
  const { path } = routes;
  // Compared by what it says: `pages` is written where the application draws, new each time.
  const shown = JSON.stringify(referenceAtPath(routes.pages, path) ?? null);
  const page = useMemo(
    () => ({
      path,
      resource: (JSON.parse(shown) as ResourceRef | null) ?? undefined,
      router,
    }),
    [path, shown, router],
  );
  const cut = useMemo(() => {
    const { resource } = page;
    if (resource === undefined || resource.id !== undefined) return null;
    const selection = scopeOfRef(resource);
    const archived = archivedOfRef(resource);
    if (selection === undefined && archived === undefined) return null;
    return { key: `${resource.domain}:${resource.kind}`, selection, archived };
  }, [page]);
  return (
    <Page.Provider value={page}>
      <ListScopeProvider value={cut}>{children}</ListScopeProvider>
    </Page.Provider>
  );
}

/** The page of the application around, or `null` where it gave no `routes`. */
export function usePageOnScreen(): PageOnScreen | null {
  return useContext(Page);
}
