# Maintaining the documentation

The documentation describes the package as it is. A change to a component updates its page in the
same pull request; history lives in git, so a page has no "before/after", no migration notes and
no proposed work.

<a id="component-page-template"></a>

## The component page template

Each component page has these sections, in this order:

1. **The problem**, with a business example (an invoice, a payment, a chat): what goes wrong
   without the component.
2. **The engineering concept**, with its name in the industry and a real reference (Fowler, Evans,
   Hohpe & Woolf, an RFC, the W3C, OpenTelemetry, CloudEvents).
3. **How the industry solves it, and the alternatives**: a table of two to four approaches and
   their trade-offs.
4. **How Sincpro does it, and why**: the decisions and their reasons, consistent with
   `sincpro_framework`.
5. **A diagram** (`mermaid`) of any flow that is not trivial.
6. **An executable example** in ` ```ts runnable ` blocks, with `assert` lines that prove
   what the text claims.
7. **The reference**: the public API, options and errors.
8. **What it does not do**, and known limits, where there are any.

<a id="executable-examples"></a>

## Executable examples

Every ` ```ts runnable ` block of a page is joined, in order, into one module and imported
by `tests/docs/examples.test.ts`. Register a new page in its `RUNNABLE` list. Import from
`@sincpro/client-framework` (and its entries, such as `/codegen` or `/testing`) as an application
does. Use `node:assert/strict`. A block without `runnable` is an excerpt and is only read.

`tests/docs/links.test.ts` checks every relative link and `#anchor` of the README and of `docs/`.
Give a section other pages link to an explicit `<a id="…"></a>`.

## Style

- English, affirmative and precise: say what the package does.
- Keep code identifiers verbatim.
- Use the backend's words ([ubiquitous language](UBIQUITOUS_LANGUAGE.md)).
- Only cite external sources that exist; prefer canonical URLs.
