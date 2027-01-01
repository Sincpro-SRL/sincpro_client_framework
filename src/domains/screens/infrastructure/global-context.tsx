"use client";

import {
  type NameBook,
  nameBook,
  type SavedViews,
  type Trail,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import { installTimeZone } from "@sincpro/client-framework/domains/common/infrastructure/time";
import type { ApplicationRoutes } from "@sincpro/client-framework/domains/composition/entrypoints";
import { processContext } from "@sincpro/client-framework/domains/context/entrypoints";
import {
  type MetaStore,
  metaStore,
  NobodyAnswers,
  type OperationTransport,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  type Entity,
  entityFor,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  type DateStyle,
  installCurrency,
  installDateStyle,
  installRegion,
  modelsOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import type { Uploads } from "@sincpro/client-framework/domains/files/entrypoints";
import { QueryCache } from "@sincpro/client-framework/domains/queries/entrypoints";
import { withRepeatableReadings } from "@sincpro/client-framework/domains/queries/entrypoints/internal";
import { ApplicationRoutesProvider } from "@sincpro/client-framework/domains/screens/infrastructure/routes";
import { useContextValues } from "@sincpro/client-framework/domains/screens/infrastructure/use-context-values";
import {
  type ChangeFeed,
  type NoticeHub,
  processChanges,
  screensOperations,
  type Transport,
} from "@sincpro/client-framework/domains/server/entrypoints";
import type { Meta } from "@sincpro/criteria";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/** What the provider holds for everything under it. */
export type GlobalContextValue = {
  /** What the screens read and write: each call a use case of `screens` (`screensOperations`). */
  operations: OperationTransport;
  /** REST's own transport, for a file's bytes (`uploadTo`); none: a file field is read only. */
  transport: Transport | undefined;
  locale: string | undefined;
  metas: MetaStore;
  /** The application's entities: what a relation of a model is resolved to. */
  entities: readonly Entity[];
  /** Where each open record came from (`Trail`), by the key its reference carries. */
  trails: Map<string, Trail>;
  /** The process's context now: a reading reads again when it changes (another company). */
  context: Readonly<Record<string, unknown>>;
  /** Where writes are announced: a reading reads again when one touches it (`useWrites`). */
  changes: ChangeFeed;
  /** The screens' queries to use cases, cached and shared by query key (`useServiceQuery`). */
  queries: QueryCache;
  /** The names of records by key, asked one request per collection (`useNameOf`). */
  names: NameBook;
  /** How dates are written now — a piece that keeps its texts compares it to know when to
   *  write them again. */
  dateStyle: DateStyle;
  /** The business's currency, its region and its zone, when they were installed: what a piece that
   *  is drawn again only when it says something else compares, as `dateStyle`. */
  currency: string | undefined;
  region: string | undefined;
  timeZone: string | undefined;
  /** Each domain event's definition, by its wire name: what a history calls a fact's fields. */
  events: Readonly<Record<string, Meta>>;
  /** Where a file a person gives goes — the application's (`GlobalContext uploads`). */
  uploads: Uploads | undefined;
  /** Where a person's views of a list are kept (`GlobalContext savedViews`); none: no list
   *  offers to save one. */
  savedViews: SavedViews | undefined;
  /** Who is who — the application's (`GlobalContext people`). */
  people: People | undefined;
  /** What changed on the server, every topic of the screens on one line (`GlobalContext
   *  notices`); none: a reading is read again only after this process's writes. */
  notices: NoticeHub | undefined;
};

/** Who is who: usernames → the names a person reads, for every username asked at once. */
export type People = (who: readonly string[]) => Promise<Readonly<Record<string, string>>>;

const Values = createContext<GlobalContextValue | null>(null);

/** Who answers a server's operation where nobody was given: said by its name, never in silence. */
const NOBODY: OperationTransport = {
  call: async ({ identity }) => {
    throw new NobodyAnswers(identity);
  },
};

/**
 * What a `<GlobalContext>` takes: who answers, what is known before asking, and how the
 * business reads and writes its values.
 */
export type GlobalContextProps = {
  /** The operations every screen reads and writes through: the application's bounded contexts
   *  (`boundedContextOperations(…)`), or a wire (`restOperations(…)`). Without them, a server's
   *  operation says that nobody answers it; a use case of the application's own needs none. */
  operations?: OperationTransport;
  /** REST's transport, where a file's bytes go (`uploadTo`) — needed only with `uploads`. */
  transport?: Transport;
  /** The language labels and values are read in (`"es"`); the model's `default` without it. */
  language?: string;
  /** Definitions known before any request, by entity key: the preload. */
  metas?: Readonly<Record<string, Meta>>;
  /** The entities of the application: a form draws a many2one as a picker of the one its
   *  model points at (`relation: "Cliente"`) without being told. */
  entities?: readonly Entity[];
  /** Where the business is (IANA: `"America/La_Paz"`) — the application's, or the company's
   *  the user works in: every date and time reads and is typed on its wall clock. Without it,
   *  the device's. */
  timeZone?: string;
  /** How every date is written: `numeric` (the default) — «16/11/2026», «16/11/2026 15:36»,
   *  day first whatever the language — or `literal`, the month in words, where space asks
   *  for a word (a phone). */
  dateStyle?: DateStyle;
  /** The business's currency (`"BOB"`): an amount the model draws as money (`widget: money`)
   *  travels bare, and is written in it. Without it, rounded to cents with no symbol. */
  currency?: string;
  /** Where numbers and money are written as the business writes them (`"es-BO"`: «Bs 1.150,50»),
   *  apart from the language of the words (`locale`). Without it, numbers follow `locale`. */
  region?: string;
  /** Each domain event's definition, by its wire name — `eventMetasOf(contract)`: a record's history names each fact's own fields in its words. */
  events?: Readonly<Record<string, Meta>>;
  /**
   * Where a file a person gives goes — a record's file or image field, a picture inside a rich
   * text: the application's Command asks the backend for an upload id, and the framework sends
   * the bytes there with their progress (`Uploads`). Without it, a file field is read only and a
   * rich text takes no pictures.
   */
  uploads?: Uploads;
  /** Where a person's views of a list are kept: the application's store, or this device's.
   *  Without it no list offers to save one — what was searched
   *  may name a customer, and only the application knows where that may be kept. Memoise it:
   *  another store reads again. */
  savedViews?: SavedViews;
  /**
   * Who is who: the names of the people a record's history and authorship name by username
   * («jperez» → «Juana Pérez»). The application's use case answers them — the accounts are its
   * bounded context's —, asked once for every username a screen shows. Without it, the
   * usernames are shown.
   */
  people?: People;
  /** Where writes are announced — the process's (`processChanges`) unless a test gives another. */
  changes?: ChangeFeed;
  /**
   * What changed on the server — another person, another device, a webhook: a record's
   * conversation, an interaction, the bell — on one line (`noticeHub(serverSentNotices({ url:
   * "/api/changes", EventSource }))`, @sincpro/client-framework). Each reading whose answer names
   * its topic reads again when it moved. Without it, they read again only after this process's
   * writes.
   */
  notices?: NoticeHub;
  /**
   * The application's own router: which page shows what, where the person is, how to go somewhere.
   * With it a record and a list are drawn on a page of the application's, with no
   * workspace: they open, leave and lead back by its paths, and what no page shows is not offered.
   * A view of the workspace keeps its own.
   */
  routes?: ApplicationRoutes;
  children: ReactNode;
};

/**
 * Who answers, in which language a screen reads, and which model definitions are already
 * known — for everything under it.
 *
 * Context: a view receives its record reference and nothing else, so the transport reaches it through context, set once where the
 * application starts.
 *
 * This is the GLOBAL part, and only that. What an OPENING carries is its reference's
 * (`params`: a company, a filter, a default), which survives a reload and a link. A value the backend must see on every request (the active company) goes in the
 * process's context (`processContext.set({ company_id })`, @sincpro/client-framework): every
 * request under this provider carries it in `sincpro-context` (`screensOperations`), and a change
 * reads every screen again. The language is one of those values: the provider puts its `locale`
 * there as `lang`, so what the server writes in the call's language — a dry run's «Se eliminará
 * «F-0042»», a use case's message — comes in the screen's. An application that sets `lang`
 * itself keeps its own.
 *
 * What was written is the process's too (`processChanges`, @sincpro/client-framework): every write
 * a transport of the framework sends is announced there, whoever sent it — a screen, or a use
 * case's generated client. A reading on screen follows it (`useWrites`) and reads again when a
 * write touches what it shows; the names in cells (`useNameOf`) are asked through one book per
 * transport and company (`nameBook`), and forget what a write touches.
 */
export function GlobalContext({
  operations = NOBODY,
  transport,
  language: locale,
  metas: seed,
  entities = NO_ENTITIES,
  timeZone,
  dateStyle = "numeric",
  currency,
  region,
  events = NO_EVENTS,
  uploads,
  savedViews,
  people,
  changes = processChanges,
  notices,
  routes,
  children,
}: GlobalContextProps) {
  // Installed before the children draw, and again when it changes (another company): the
  // formatters read it, so it cannot wait for an effect.
  const zoned = useRef<string | undefined | null>(null);
  if (zoned.current !== timeZone) {
    installTimeZone(timeZone);
    zoned.current = timeZone;
  }
  // The same for how dates and money are written: read by every text, so before any draws.
  // The screens' language is the call's (`lang`, sincpro_framework's `ContextKey.LANG`): before
  // anything reads, so the first requests already carry it — never over one the app set.
  const spoke = useRef<string | null>(null);
  const speak = () => {
    const now = processContext.get("lang");
    if (locale === undefined || now === locale) return;
    if (now !== undefined && now !== spoke.current) return;
    spoke.current = locale;
    processContext.set({ lang: locale });
  };
  if (spoke.current === null) speak();
  // Only a new language says it again.
  useEffect(speak, [locale]);
  const styled = useRef<string | null>(null);
  const style = `${dateStyle}|${currency ?? ""}|${region ?? ""}`;
  if (styled.current !== style) {
    installDateStyle(dateStyle);
    installCurrency(currency);
    installRegion(region);
    styled.current = style;
  }
  // One store for the provider's life: a new seed object on a re-render must not forget what
  // the screens already learned — and what it brings that they did not know is added, as when a
  // bounded context is added to an application that is running.
  const [metas] = useState(() => metaStore());
  useBroughtModels(metas, entities, seed);
  const [trails] = useState(() => new Map<string, Trail>());
  const [queries] = useState(() => new QueryCache());
  // What the screens read and write is a use case of `screens` (`screensOperations`,
  // client-framework): each call traced, carrying the process's context (the company, the
  // tenant) read at the moment it is sent, and reported when it failed unexpectedly.
  // A reading that got no answer may be asked again (`withRepeatableReadings`).
  const screens = useMemo(
    () => withRepeatableReadings(screensOperations(operations)),
    [operations],
  );
  // When the context changes, every reading on screen reads its same question again — a list
  // keeps its filter, order and page, a record what was typed (`useCollection`, `useRecord`). The
  // transport stays the same one: a new one would start every reading over.
  const context = useContextValues(processContext);
  // One book per transport and company: another company's names are not this one's.
  const names = useMemo(
    () => nameBook(screens, metas),
    // `context` renews it: what was named in one company is asked again in the next.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [screens, metas, context],
  );
  useEffect(() => changes.follow((change) => names.changed(change)), [changes, names]);
  // Every query that follows what a write touched is old — its screen shown or not.
  useEffect(() => changes.follow((change) => queries.changed(change)), [changes, queries]);
  // Another company: every cached Response may be another; the screens fetch again.
  const contextShown = useRef(context);
  useEffect(() => {
    if (contextShown.current === context) return;
    contextShown.current = context;
    queries.invalidateAll();
  }, [queries, context]);
  const value = useMemo(
    () => ({
      operations: screens,
      transport,
      locale,
      metas,
      entities,
      trails,
      context,
      changes,
      queries,
      names,
      dateStyle,
      currency,
      region,
      timeZone,
      events,
      uploads,
      savedViews,
      people,
      notices,
    }),
    [
      screens,
      transport,
      locale,
      metas,
      entities,
      trails,
      context,
      changes,
      queries,
      names,
      dateStyle,
      currency,
      region,
      timeZone,
      events,
      uploads,
      savedViews,
      people,
      notices,
    ],
  );
  return (
    <Values.Provider value={value}>
      {routes === undefined ? (
        children
      ) : (
        <ApplicationRoutesProvider routes={routes}>{children}</ApplicationRoutesProvider>
      )}
    </Values.Provider>
  );
}

const NO_ENTITIES: readonly Entity[] = [];
const NO_EVENTS: Readonly<Record<string, Meta>> = {};

/** What is known where no application was said: how things are written by default, and nobody to
 *  carry a server's operations. */
function alone(): GlobalContextValue {
  const metas = metaStore();
  return {
    operations: NOBODY,
    transport: undefined,
    locale: undefined,
    metas,
    entities: NO_ENTITIES,
    trails: new Map(),
    context: {},
    changes: processChanges,
    queries: new QueryCache(),
    names: nameBook(undefined, metas),
    dateStyle: "numeric",
    currency: undefined,
    region: undefined,
    timeZone: undefined,
    events: NO_EVENTS,
    uploads: undefined,
    savedViews: undefined,
    people: undefined,
    notices: undefined,
  };
}

/**
 * What the `GlobalContext` around holds: the operations, the language, the structures known, the
 * process's context. Outside one, what needs no application: a list of rows in hand, a form over an
 * object or a use case of one's own work there as they are, each with its own. What asks a server
 * says that nobody answers it. `useGlobalContextIfAny` says whether there is one.
 */
export function useGlobalContext(): GlobalContextValue {
  const around = useContext(Values);
  const [own] = useState(() => (around === null ? alone() : null));
  return around ?? own ?? alone();
}

/**
 * Puts in the store the models it does not know yet: what was given, and under it what the
 * entities carry (a generated entity has its model). While rendering, before the screens under it
 * render: they read the store as they draw. What the store already knows is never replaced.
 */
function useBroughtModels(
  store: MetaStore,
  entities: readonly Entity[] | undefined,
  metas: Readonly<Record<string, Meta>> | undefined,
) {
  const brought = useRef<Readonly<Record<string, Meta>> | undefined>(undefined);
  const carried = useRef<readonly Entity[] | undefined>(undefined);
  const bring = (models: Readonly<Record<string, Meta>>) => {
    for (const [key, meta] of Object.entries(models))
      if (store.get(key) === undefined) store.set(key, meta);
  };
  if (metas !== undefined && brought.current !== metas) bring(metas);
  brought.current = metas;
  if (entities !== undefined && carried.current !== entities) bring(modelsOf(entities));
  carried.current = entities;
}

/** The provider's values, or `null` outside one: for a piece that works without it
 *  (`ServiceButton` runs a use case, which needs no provider). */
export function useGlobalContextIfAny(): GlobalContextValue | null {
  return useContext(Values);
}

/** The declared entity a relation points at (`"Cliente"`), or `undefined`. */
export function useEntityFor(target: string | undefined): Entity | undefined {
  const { entities, metas } = useGlobalContext();
  return target === undefined ? undefined : entityFor(entities, target, metas.get);
}

/**
 * The models one part of the application brings — a face, a lazily loaded bounded context —:
 * their entities, their definitions and their facts, added to the provider's for the screens
 * under it.
 *
 *     <GlobalContext operations={operations}>                    ← the public site: none
 *       <ModelDefinitions metas={metasOf(billing)} events={eventMetasOf(billing)}>
 *         <Backoffice />                                             ← loads them with its code
 *       </ModelDefinitions>
 *     </GlobalContext>
 *
 * Context: the definitions were the provider's only, so an application that serves a public site
 * and a backoffice from one provider shipped every model to every page (1.1 MB on one's home
 * page, read by nobody there). Brought here, they travel with the code that needs them.
 *
 * `metas` go into the process's one store — what the provider learned from the server is never
 * replaced by a snapshot written at build time —, so once a face brought them every screen knows
 * them, as if the server had sent them. `entities` (what a relation is resolved to) and `events`
 * (the facts of a history) are added over the provider's for the screens under this one only.
 */
export function ModelDefinitions({
  entities,
  metas,
  events,
  people,
  children,
}: {
  /** Its entities: a relation of one of its models is drawn with them. */
  entities?: readonly Entity[] | undefined;
  /** Each entity's model by its key (`metasOf(contract)`): drawn with no request for it. */
  metas?: Readonly<Record<string, Meta>> | undefined;
  /** Each domain event's definition by its name (`eventMetasOf(contract)`). */
  events?: Readonly<Record<string, Meta>> | undefined;
  /** Who is who on this face's screens (`GlobalContext people`), when the face names its
   *  people and the provider around it does not. */
  people?: People | undefined;
  children?: ReactNode;
}) {
  const above = useGlobalContext();
  useBroughtModels(above.metas, entities, metas);
  const value = useMemo(
    () =>
      entities === undefined && events === undefined && people === undefined
        ? above
        : {
            ...above,
            ...(entities === undefined
              ? {}
              : {
                  entities: [
                    ...above.entities,
                    ...entities.filter((one) => !above.entities.includes(one)),
                  ],
                }),
            ...(events === undefined ? {} : { events: { ...above.events, ...events } }),
            ...(people === undefined ? {} : { people }),
          },
    [above, entities, events, people],
  );
  return <Values.Provider value={value}>{children}</Values.Provider>;
}
