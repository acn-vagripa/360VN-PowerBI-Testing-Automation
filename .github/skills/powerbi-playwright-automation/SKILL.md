---
name: powerbi-playwright-automation
description: Develop, debug and maintain Playwright + Cucumber.js (TypeScript, ESM) automation for Power BI reports embedded in iframes. Use for finding the Power BI iframe, analyzing pasted Power BI DOM, mapping matrix/table headers to cells via aria-colindex, reading visible or virtualized visual data, Cucumber assertions on visible values, locator/strict-mode/timeout errors inside Power BI frames, and browser-console vs WebStorm output issues.
---

# powerbi-playwright-automation

## When to use

Activate for Power BI + Playwright/Cucumber work, e.g.:

- "How do I find the correct Power BI iframe?"
- "Here is a Power BI matrix row DOM. Extract it without hardcoding measure names."
- "Map Power BI headers and cells dynamically using aria-colindex."
- "Why is browser console output not appearing in WebStorm?"
- "This Cucumber step times out inside a Power BI iframe."
- "Detect whether this visual is a matrix, table, canvas, or unsupported visual."
- "Extract only currently visible Power BI rows."
- "Handle a virtualized Power BI matrix without exportData."
- "Create a Cucumber assertion for a visible Power BI value."
- "Review this locator and remove generated Power BI classes."

Inputs accepted: questions, pasted DOM/HTML, Playwright code, `.feature` files, steps, utilities, selectors, errors, timeouts, strict-mode errors, browser-console and WebStorm Run/Debug output.

## Repository facts (inspected; re-verify if files changed)

- TypeScript, ES modules (`"type": "module"`); run via `tsx` (`NODE_OPTIONS=--import=tsx cucumber-js`). `strict`, `noUnusedLocals`, `noUnusedParameters` are on.
- `@playwright/test` 1.63.0 (used as a library inside Cucumber; **no `playwright.config.*`**), `@cucumber/cucumber` 10.9.0, `powerbi-client` 2.25.0.
- Config: `cucumber.cjs` (CommonJS) with profiles `default`, `demo`, `uat`, `prod`, `compare`, `ocr`; imports `src/tests/steps/**/*.ts` and `src/tests/support/**/*.ts`; reports in `reports/`.
- Layout: `src/tests/features/*.feature`, `src/tests/steps/*.steps.ts`, `src/tests/support/{world,hooks,utility,events}.ts`.
- World (`CustomWorld`): `browser`, `context`, `page`, `frame?: Frame`, `growthEngineEnvironment?`. Hooks launch Chromium in `BeforeAll`, create context/page in `Before`; env flags: `HEADLESS`, `DEVTOOLS`, `SLOW_MO_MS`, `TRACE`, `STEP_TIMEOUT_MS` (default 60 s).
- No page-object classes. DOM/iframe logic lives in `support/utility.ts`: `waitForDashboardReportReady(page)` returns the report `Frame` (stored in `this.frame`), `locatePbiActionElement(frame, label)`, `extractVisualDataViaDom`, `extractVisualDataViaOcr`. Follow this utility-function pattern; keep DOM logic out of steps.
- Known caveat: `waitForDashboardReportReady` falls back to the **first iframe** when no `src` fragment matches, and polls with `waitForTimeout`. Do not copy those patterns into new code.
- `powerbi-client` is imported only in `../../../src/tests/functions/powerbiEmbed.ts` (a local demo page, `powerbi-demo.html`), **not** in the automation against the real application. It cannot reach the application's own report instance.
- Existing Copilot instructions elsewhere: user-level instructions (security, a11y, green software, generated-code marker comment, JSDoc headers). Follow them.
- Skill format: Agent Skills — `.github/skills/<name>/SKILL.md` with `name`/`description` frontmatter.

## Hard rules

1. Never invent selectors, iframe attributes, test IDs, roles, classes, labels or text. Use only supplied DOM or repository evidence.
2. Do not assume all visuals share a DOM; Table, Matrix, SVG, canvas, custom and virtualized visuals differ. Validate structure before extraction.
3. Do not hardcode measure keys, `data-query-ref` values, or column positions (unless asked and verified). Result keys come from visible headers / accessible names.
4. Prefer roles/ARIA (`role`, `aria-colindex`, `aria-rowindex`) over generated/hashed Power BI classes. No XPath unless nothing else works (existing `xpath=ancestor::` use in `utility.ts` is legacy).
5. No `waitForTimeout()` by default; no "just raise the timeout" in response to locator failures. Wait on conditions (`expect.poll`, `locator.waitFor`, `waitForFunction`).
6. Do not assume the first iframe is the report, or that an iframe has a title/URL, before inspecting. Never pick `about:blank` frames without confirming target DOM.
7. Keep `Frame`, `FrameLocator`, `Locator`, `ElementHandle` distinct (`this.frame` is a `Frame`; `frame.locator()` is fine, `frameLocator()` is only on `Page`/`Frame` to enter a child iframe).
8. Validate what the user sees via Playwright DOM; do not default to `exportData()`.
9. Label fragile/unsupported approaches explicitly.
10. Make the smallest safe change in the existing style. Do not modify `package.json` dependencies.
11. Import button in UI is not available or accessible in the automation; do not recommend it. Use only DOM/ARIA evidence.

## powerbi-client policy

Secondary and optional. Recommend only if runtime/repo evidence shows the app exposes a usable report instance, the SDK operation is supported, and the API beats DOM reading. Never recommend it merely because it is installed. If installed but unused against the app, say so; do not uninstall unless asked.

## Workflow

**Frame discovery** (one step at a time when interactive):

```ts
// Generated by GitHub Copilot - Nov-26-2026
console.log(page.frames().map((f, index) => ({ index, name: f.name(), url: f.url() })));
console.log(
  await page.locator('iframe').evaluateAll((els) =>
    els.map((el, index) => ({
      index,
      title: el.getAttribute('title'),
      name: el.getAttribute('name'),
      src: el.getAttribute('src'),
    })),
  ),
);
```

Diagnostics run from inside the Power BI document list Power BI's *internal* iframes, not the host app's outer iframe. Confirm the frame holds the target DOM (e.g. `await frame.locator('[role="row"]').count()`) before using it.

**Pasted DOM**: classify it (cell / row / matrix / table / visual container / scroll container), state only the relevant finding, request the minimum extra ancestor/sibling DOM, one diagnostic at a time.

**Confirmed matrix pattern** (this application):

```html
<div role="row" row-index="3" aria-rowindex="5">
  <div role="rowheader" column-index="0" aria-colindex="1">Advanced AI - Gen AI</div>
  <div role="gridcell" column-index="2" aria-colindex="4">$797M</div>
</div>
```

Map each `rowheader`/`gridcell` to the `columnheader` with the same `aria-colindex`. If no matching header exists (e.g. the row-header column's header is missing), fall back to a labelled placeholder such as `Column <n>`, and state it. Do not assume `aria-colindex` is contiguous.

**`root` parameter**: always document it as "the smallest element containing one complete table/matrix including headers and data rows" — never the whole document, a row or a cell. If unknown, derive it from a known row by walking up to the nearest ancestor passing the compatibility check, then validate.

**Browser vs Node context**: code inside `evaluate()` runs in the browser; `console.log` there does not reach WebStorm. Return data and log in Node. If browser logs are needed: `page.on('console', m => console.log('[BROWSER:' + m.type() + '] ' + m.text()))` (register before the action; frames' logs arrive via the page).

## Reference: detection and extraction

```ts
// Generated by GitHub Copilot - Nov-26-2026
/**
 * Runs in the browser (inside evaluate). Reports counts used to judge compatibility.
 * @param root Smallest element containing one complete table/matrix, headers included.
 */
function inspectPowerBiVisual(root: Element) {
  return {
    rows: root.querySelectorAll('[role="row"]').length,
    rowHeaders: root.querySelectorAll('[role="rowheader"]').length,
    gridCells: root.querySelectorAll('[role="gridcell"]').length,
    columnHeaders: root.querySelectorAll('[role="columnheader"]').length,
    hasColumnIndexes: root.querySelector('[aria-colindex]') !== null,
    hasRowIndexes: root.querySelector('[aria-rowindex]') !== null,
  };
}

/** Compatibility with the aria-colindex extractor only; not proof for every Power BI visual. */
function isSupportedPowerBiTable(root: unknown): boolean {
  if (!(root instanceof Element)) return false;
  return Boolean(
    root.querySelector('[role="row"]') &&
      root.querySelector('[role="gridcell"][aria-colindex]') &&
      (root.querySelector('[role="columnheader"][aria-colindex]') ||
        root.querySelector('[role="rowheader"][aria-colindex]')),
  );
}
```

Normalized extractor output (adapter style: `MatrixExtractor`, `TableExtractor`, `AccessibleGridExtractor`, `UnsupportedVisualDetector` — create only those a confirmed use case needs):

```ts
// Generated by GitHub Copilot - Nov-26-2026
interface VisualData {
  type: 'matrix' | 'table';
  headers: string[];
  rows: Record<string, string>[];
  metadata: { visibleRowCount: number; virtualized: boolean };
}
```

Core mapping logic (executed via `frame.locator(rootSelector).evaluate(...)` where `rootSelector` is derived from evidence, with the compatibility check above run first):

```ts
// Generated by GitHub Copilot - Nov-26-2026
const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const colIndex = (el: Element) => Number(el.getAttribute('aria-colindex'));

const headerByCol = new Map<number, string>();
root.querySelectorAll('[role="columnheader"][aria-colindex]').forEach((h) =>
  headerByCol.set(colIndex(h), text(h)),
);

const rows = [...root.querySelectorAll('[role="row"]')]
  .filter((r) => r.querySelector('[role="gridcell"], [role="rowheader"]'))
  .map((r) =>
    Object.fromEntries(
      [...r.querySelectorAll('[role="rowheader"], [role="gridcell"]')].map((c) => [
        headerByCol.get(colIndex(c)) ?? `Column ${colIndex(c)}`,
        text(c),
      ]),
    ),
  );
```

Watch for duplicate header names (keys would collide) — disambiguate by suffixing the column index and say so.

## Virtualized visuals

Power BI renders only visible rows and recycles DOM. Therefore:

- `locator.count()` / visible rows ≠ dataset size; set `metadata.virtualized` only on evidence (e.g. rows change on scroll, `aria-rowcount` larger than rendered rows).
- If only visible values must be validated: snapshot once, **do not scroll**.
- If a full read is requested: identify the real scroll container (the scrollable ancestor of the rows, check `scrollHeight > clientHeight`), snapshot first, scroll by ~one viewport, wait until row content changes (`waitForFunction`, not a sleep), dedupe by stable visible values (row header + `aria-rowindex`), stop when `scrollTop + clientHeight >= scrollHeight` or no new rows appear, and cap iterations to avoid infinite loops.

## Debugging order

1. One small diagnostic. 2. Return structured data to Node and log it (WebStorm). 3. Frame URL/name. 4. Locator `count()`. 5. Visibility/attachment. 6. Role/ARIA inspection. 7. `page.pause()`/Inspector (`DEVTOOLS=true`, `SLOW_MO_MS`). 8. Screenshot/trace (`TRACE=true`; `npm run trace:show`).

For a failing locator state: what failed, likely cause, the exact focused check, the smallest correction. Typical causes: wrong frame (host vs report vs internal), content still rendering, strict-mode multiple matches (scope to the visual root or use `.filter()`; avoid blind `.first()`), virtualization hiding the row.

## Locator order

`getByRole` → `getByLabel` → `getByPlaceholder` → `getByText` → `getByTitle` → `getByTestId` → stable attributes → CSS → XPath (last resort). For matrix data, role + `aria-colindex` relationships usually beat text locators.

## Cucumber output conventions

- Match the repo: utility function in `support/utility.ts` (or a new file in `support/`), thin step in `steps/*.steps.ts` using `this.frame ?? await waitForDashboardReportReady(this.page!)`, typed `this: CustomWorld`.
- Provide only the layers needed. Assertions use `expect` from `@playwright/test` with auto-retrying forms (`expect.poll`, `expect(locator)`), compare against **visible** text.
- Add a JSDoc header to every new function and the "Generated by GitHub Copilot - <MMM-dd-YYYY>" marker above generated blocks.

Example step (illustrative; adapt names to the real feature):

```ts
// Generated by GitHub Copilot - Nov-26-2026
Then('the {string} row shows {string} under {string}', async function (this: CustomWorld, rowLabel: string, expected: string, header: string) {
  const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
  await expect
    .poll(async () => (await readVisibleMatrixRow(frame, rowLabel))[header])
    .toBe(expected);
});
```

`readVisibleMatrixRow` would be a new utility implementing the mapping above; it does not exist yet.

## Response format

Technical questions:

### Diagnosis
### Recommended change
### Why
### Next check (only one, only if needed)

Simple questions: answer directly. Be concise, copy-ready for WebStorm, no repeated input, no full framework unless requested.


