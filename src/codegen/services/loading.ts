import type * as TS from "typescript";

type Ts = typeof TS;

/** A folder's index, in any of the extensions an application writes. */
export const INDEX = /(^|\/)index\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** Whether every name is of a type alone (`{ type Paid }`): with no name, nothing says it is. */
function areTypes(names: readonly { readonly isTypeOnly: boolean }[]): boolean {
  return names.length > 0 && names.every((one) => one.isTypeOnly);
}

/** Whether an import or a re-export is there only for its types, and so loads nothing. */
function isOfTypes(
  ts: Ts,
  one: TS.ImportDeclaration | TS.ExportDeclaration,
  keepsNames: boolean,
): boolean {
  if (ts.isExportDeclaration(one)) {
    const { exportClause, isTypeOnly } = one;
    if (isTypeOnly) return true;
    if (keepsNames || exportClause === undefined) return false;
    return ts.isNamedExports(exportClause) && areTypes(exportClause.elements);
  }
  const { importClause } = one;
  if (importClause === undefined) return false;
  if (importClause.isTypeOnly) return true;
  const { name, namedBindings } = importClause;
  if (keepsNames || name !== undefined || namedBindings === undefined) return false;
  return ts.isNamedImports(namedBindings) && areTypes(namedBindings.elements);
}

/**
 * The modules a module loads when it is loaded, as it writes them:
 *
 *     import "./pay.feature";                        ->  loaded
 *     export { Pay } from "./pay.feature";           ->  loaded
 *     import type { Paid } from "./pay.feature";     ->  not: a type is not there when it runs
 *     const later = () => import("./pay.feature");   ->  not now
 *
 * `keepsNames`: the application's compiler leaves `import { type Paid } from` as an import with no
 * names (`verbatimModuleSyntax`), which loads the module.
 */
export function loadedBy(
  ts: Ts,
  name: string,
  source: string,
  { keepsNames }: { keepsNames: boolean },
): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, false);
  return file.statements.flatMap((one) => {
    if (!ts.isImportDeclaration(one) && !ts.isExportDeclaration(one)) return [];
    const { moduleSpecifier } = one;
    if (moduleSpecifier === undefined || !ts.isStringLiteral(moduleSpecifier)) return [];
    return isOfTypes(ts, one, keepsNames) ? [] : [moduleSpecifier.text];
  });
}

/** What a contract's client calls its operations, and what registers a service for one. */
const OPERATIONS = "operations";
const REGISTERS: ReadonlySet<string> = new Set(["feature", "appService"]);

/**
 * Whether a module registers a service for an operation of a contract — alone or in a list, and
 * whatever the module calls the contract's `operations`:
 *
 *     @paymentsBoundedContext.feature(operations.CommandChargeDue)
 *     bankBoundedContext.feature([CommandAskBalance, bank.CommandBalance], AskBalance)
 */
export function registersForOperation(ts: Ts, name: string, source: string): boolean {
  if (!source.includes(OPERATIONS)) return false;
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, false);
  const called = new Set([OPERATIONS]);
  for (const one of file.statements) {
    if (!ts.isImportDeclaration(one)) continue;
    const names = one.importClause?.namedBindings;
    if (names === undefined || !ts.isNamedImports(names)) continue;
    for (const { propertyName, name: own } of names.elements)
      if (propertyName?.text === OPERATIONS) called.add(own.text);
  }
  const isOperation = (dto: TS.Expression): boolean => {
    if (!ts.isPropertyAccessExpression(dto)) return false;
    const { expression } = dto;
    return ts.isIdentifier(expression)
      ? called.has(expression.text)
      : ts.isPropertyAccessExpression(expression) && expression.name.text === OPERATIONS;
  };
  const registers = (node: TS.Node): boolean => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      REGISTERS.has(node.expression.name.text)
    ) {
      const [asked] = node.arguments;
      const dtos =
        asked === undefined
          ? []
          : ts.isArrayLiteralExpression(asked)
            ? asked.elements
            : [asked];
      if (dtos.some(isOperation)) return true;
    }
    return ts.forEachChild(node, (child) => registers(child) || undefined) ?? false;
  };
  return registers(file);
}

/**
 * The services registered for an operation that their `services/index` does not load:
 *
 *     services/index.ts               export { CancelIssue } from "./issue/cancel.feature"
 *     services/issue/cancel.feature   ->  loaded
 *     services/issue/send.feature     ->  not loaded: said
 *
 * Context: a use case with a Command of the application is loaded by whoever names the Command. One
 * for an operation of the contract is asked by the operation, which the server answers when nobody
 * else is registered: a service nobody loaded would be skipped in silence, and its rule with it.
 */
export function unloadedServices(
  registered: readonly string[],
  files: readonly string[],
  loadsOf: (file: string) => readonly string[],
): string[] {
  const loadedIn = new Map<string, ReadonlySet<string>>();
  const loadedFrom = (services: string): ReadonlySet<string> => {
    const known = loadedIn.get(services);
    if (known !== undefined) return known;
    const pending = files.filter(
      (one) =>
        one.startsWith(services) &&
        INDEX.test(one) &&
        !one.slice(services.length).includes("/"),
    );
    const loaded = new Set(pending);
    for (const one of pending)
      for (const next of loadsOf(one))
        if (!loaded.has(next)) {
          loaded.add(next);
          pending.push(next);
        }
    loadedIn.set(services, loaded);
    return loaded;
  };
  return registered.filter((file) => {
    const services = /^(.*\/services\/|services\/)/.exec(file)?.[0] ?? "";
    return !loadedFrom(services).has(file);
  });
}
