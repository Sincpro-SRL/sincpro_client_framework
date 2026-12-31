import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import tseslint from "typescript-eslint";

/** What the package's own modules may not write. */
const RESTRICTED = [
  {
    // `value as unknown as X` turns the compiler off: two types that do not overlap are a
    // mistake it would have said. One assertion (`as X`) is still checked; an annotation, more.
    // Where nothing else will do, the line says why (`eslint-disable-next-line … -- reason`).
    selector: "TSAsExpression > TSAsExpression[typeAnnotation.type='TSUnknownKeyword']",
    message:
      "`as unknown as` turns the compiler off: annotate, assert once, or say why it cannot.",
  },
  {
    // The export side of `no-import-type-side-effects`: emitted as `export {} from "x"`.
    selector:
      "ExportNamedDeclaration[exportKind='value'][source]:not(:has(ExportSpecifier[exportKind='value']))",
    message:
      'Only types: write `export type { … } from "…"`, or the module loads for nothing.',
  },
  {
    // Between tags, `/* … */` and `// …` are not comments: they are drawn.
    selector: "JSXText[value=/^\\s*\\/[/*]/m]",
    message: "Between tags this is text on the screen: write it as `{/* … */}`.",
  },
];

/** A name has one home, the module that declares it, and one door, its domain's `entrypoints/`.
 *  A second door in between hides which module a name is, and loads it for whoever only wanted
 *  the other. */
const ONE_DOOR = {
  selector: "ExportNamedDeclaration[declaration=null], ExportAllDeclaration",
  message:
    "Only a domain's `entrypoints/` re-export: export it where it is declared, and import it from there.",
};

/** An `undefined` prop is an absent prop: `icon: one.icon` says what
 *  `...(one.icon === undefined ? {} : { icon: one.icon })` says, and the compiler reads it — a spread
 *  hides a prop the component does not take. After a spread that can carry the same key they differ,
 *  and in an object read by its keys: there it stays. */
const UNDEFINED_IS_ABSENT = {
  meta: {
    type: "suggestion",
    fixable: "code",
    schema: [],
    messages: { direct: "An `undefined` prop is an absent prop: write `{{ written }}`." },
  },
  create({ report, sourceCode }) {
    const isNothing = (node) =>
      node.type === "ObjectExpression" && node.properties.length === 0;
    const isMaybeNothing = ({ type, consequent, alternate }) =>
      type === "ConditionalExpression" && (isNothing(consequent) || isNothing(alternate));
    const checkSpread = (spread) => {
      const siblings = spread.parent.properties ?? spread.parent.attributes;
      const { argument } = spread;
      if (siblings === undefined || !isMaybeNothing(argument)) return;
      const { test, consequent, alternate } = argument;
      const isEqual = test.operator === "===" && isNothing(consequent);
      const isUnequal = test.operator === "!==" && isNothing(alternate);
      if (!(isEqual || isUnequal) || sourceCode.getText(test.right) !== "undefined") return;
      const { properties = [] } = isEqual ? alternate : consequent;
      const [only] = properties;
      if (properties.length !== 1 || only.type !== "Property" || only.computed) return;
      const value = sourceCode.getText(test.left);
      const isAfterSpread = siblings
        .slice(0, siblings.indexOf(spread))
        .some(({ argument: other }) => other !== undefined && !isMaybeNothing(other));
      if (sourceCode.getText(only.value) !== value || isAfterSpread) return;
      const written =
        spread.type === "JSXSpreadAttribute"
          ? `${only.key.name ?? only.key.value}={${value}}`
          : only.shorthand
            ? value
            : `${sourceCode.getText(only.key)}: ${value}`;
      report({
        node: spread,
        messageId: "direct",
        data: { written },
        fix: (fixer) => fixer.replaceText(spread, written),
      });
    };
    return { SpreadElement: checkSpread, JSXSpreadAttribute: checkSpread };
  },
};

export default tseslint.config(
  {
    // tests/support/forge-contract/ holds forge's client contracts as they came and what the
    // generator wrote from them: compared byte for byte (tests/domains/codegen/services/generation.test.ts),
    // never rewritten by a formatter.
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "tests/support/forge-contract/**",
      "tests/docs/.examples/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  prettier,
  {
    plugins: { "simple-import-sort": simpleImportSort, "react-hooks": reactHooks },
    rules: {
      "simple-import-sort/imports": "error",
      "simple-import-sort/exports": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      // `import { type Meta } from "x"` with `verbatimModuleSyntax` is emitted as
      // `import {} from "x"`: the application loads the module at runtime for nothing, and two
      // files that share only types become a cycle.
      "@typescript-eslint/no-import-type-side-effects": "error",
      "no-duplicate-imports": ["error", { allowSeparateTypeImports: true }],
      // The same rule tsc applies with noUnusedParameters: a leading `_` says "unused on
      // purpose" — a slot marker component that only declares its props, a key dropped
      // from a rest spread.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    // Tests fake on purpose what they do not need: only the package is held to it.
    files: ["src/**/*.{ts,tsx}"],
    rules: { "no-restricted-syntax": ["error", ...RESTRICTED] },
  },
  {
    // What a screen is given. Below it an object is written on a wire and compared by its keys.
    files: [
      "src/domains/{fields,queries,files,records,listings,conversations,composition,screens}/**/*.{ts,tsx}",
    ],
    plugins: { sincpro: { rules: { "undefined-is-absent": UNDEFINED_IS_ABSENT } } },
    rules: { "sincpro/undefined-is-absent": "error" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    // A domain's two doors, and the package's entries.
    ignores: [
      "src/**/index.ts",
      "src/domains/*/entrypoints/internal.ts",
      "src/entrypoints/*.ts",
    ],
    rules: { "no-restricted-syntax": ["error", ...RESTRICTED, ONE_DOOR] },
  },
  {
    // What only the types know. `any` is a hole nothing else says: it travels through a function's
    // answer and every reading of it compiles. A promise nobody waits for loses its failure.
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      "@typescript-eslint/no-unsafe-argument": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-call": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-return": "error",
      "@typescript-eslint/no-unnecessary-type-assertion": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/await-thenable": "error",
    },
  },
);
