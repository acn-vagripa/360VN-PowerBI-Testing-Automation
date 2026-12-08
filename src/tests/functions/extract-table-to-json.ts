import fs from 'fs';
import path from 'path';
import type { Frame, Locator } from '@playwright/test';
import type {
  TableCell,
  TableColumn,
  TableModel,
  TableRow,
  RawColumnHeader,
  RawRow,
  RawMatrixSnapshot,
  ScrollResult
} from '../model/table.model.ts';
import { downloadsDir } from '../support/utility.ts';

const MAX_SCROLL_ITERATIONS = 1000;
const SCROLL_CHANGE_TIMEOUT_MS = 3000;

// Collects descendant frames so the matrix is found by its DOM, not by assuming the iframe.
function collectFrames(frame: Frame): Frame[] {
  return [frame, ...frame.childFrames().flatMap(collectFrames)];
}

// Creates a deterministic column key from the visible header and ARIA index.
function createColumnId(label: string, colIndex: number): string {
  return `${slugify(label) || 'column'}-${colIndex}`;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// Extracts headers and currently rendered data rows from one compatible grid.
async function snapshotMatrix(root: Locator): Promise<RawMatrixSnapshot> {
  return root.evaluate((grid) => {
    const text = (element: Element): string =>
      (element.textContent ?? '').replace(/\s+/g, ' ').trim();
    const numericAttribute = (
      element: Element,
      attribute: string
    ): number | undefined => {
      const rawValue = element.getAttribute(attribute);
      if (rawValue === null || rawValue.trim() === '') return undefined;
      const value = Number(rawValue);
      return Number.isInteger(value) && value >= 0 ? value : undefined;
    };

    const group = grid.closest('[role="group"][aria-roledescription]');
    const labelledBy = group?.getAttribute('aria-labelledby');
    const labelledText = labelledBy
      ? labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id))
          .filter((element): element is HTMLElement => element !== null)
          .map(text)
          .filter(Boolean)
          .join(' ')
      : '';
    const name =
      group?.getAttribute('aria-label')?.trim() ||
      labelledText ||
      group?.getAttribute('aria-roledescription')?.trim() ||
      'Power BI Matrix';

    const headers: RawColumnHeader[] = [];
    for (const header of grid.querySelectorAll(
      '[role="columnheader"][aria-colindex]'
    )) {
      const colIndex = numericAttribute(header, 'aria-colindex');
      if (colIndex === undefined) continue;
      headers.push({
        rowIndex:
          numericAttribute(
            header.closest('[role="row"]') ?? header,
            'aria-rowindex'
          ) ?? null,
        colIndex,
        label: text(header)
      });
    }

    const rows: RawRow[] = [];
    for (const row of grid.querySelectorAll('[role="row"]')) {
      const rowHeaders = row.querySelectorAll(
        '[role="rowheader"][aria-colindex]'
      );
      const dataCells = row.querySelectorAll(
        '[role="gridcell"][aria-colindex]'
      );
      if (rowHeaders.length === 0 && dataCells.length === 0) continue;

      const rowHeader = rowHeaders.item(0);
      const toggle = rowHeader?.querySelector('[role="button"][aria-label]');
      const toggleLabel = toggle?.getAttribute('aria-label')?.toLowerCase();
      const expandedAttribute =
        row.getAttribute('aria-expanded') ??
        rowHeader?.getAttribute('aria-expanded') ??
        toggle?.getAttribute('aria-expanded');
      const level =
        numericAttribute(row, 'aria-level') ??
        (rowHeader ? numericAttribute(rowHeader, 'aria-level') : undefined);

      let hasChildren: boolean | undefined;
      let isExpanded: boolean | undefined;
      if (expandedAttribute === 'true' || toggleLabel === 'expanded') {
        hasChildren = true;
        isExpanded = true;
      } else if (expandedAttribute === 'false' || toggleLabel === 'collapsed') {
        hasChildren = true;
        isExpanded = false;
      }

      rows.push({
        rowIndex: numericAttribute(row, 'aria-rowindex') ?? null,
        label: rowHeader ? text(rowHeader) : '',
        level,
        indent: rowHeader
          ? Number.parseFloat(getComputedStyle(rowHeader).paddingLeft) || 0
          : undefined,
        hasChildren,
        isExpanded,
        cells: [...dataCells].flatMap((cell) => {
          const colIndex = numericAttribute(cell, 'aria-colindex');
          return colIndex === undefined
            ? []
            : [{ colIndex, value: text(cell) }];
        })
      });
    }

    return {
      name,
      headers,
      rows,
      ariaRowCount: numericAttribute(grid, 'aria-rowcount'),
      ariaColCount: numericAttribute(grid, 'aria-colcount')
    };
  });
}

// Scrolls the row viewport and waits for row DOM changes instead of a fixed sleep.
async function scrollGridTo(
  root: Locator,
  requestedTop: number | null
): Promise<ScrollResult> {
  return root.evaluate(
    async (grid, { top, timeoutMs }) => {
      const firstDataRow = [...grid.querySelectorAll('[role="row"]')].find(
        (row) =>
          row.querySelector('[role="rowheader"], [role="gridcell"]') !== null
      );
      let scroller: HTMLElement | null = null;
      let ancestor = firstDataRow?.parentElement ?? null;

      while (ancestor) {
        const style = getComputedStyle(ancestor);
        const overflowY = style.overflowY;
        if (
          ancestor.scrollHeight > ancestor.clientHeight &&
          (overflowY === 'auto' ||
            overflowY === 'scroll' ||
            overflowY === 'overlay')
        ) {
          scroller = ancestor;
          break;
        }
        if (ancestor === grid) break;
        ancestor = ancestor.parentElement;
      }

      if (!scroller) {
        return {
          available: false,
          top: 0,
          maxTop: 0,
          clientHeight: 0,
          changed: false,
          originalTop: 0
        };
      }

      const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const oldTop = scroller.scrollTop;
      const target = top === null ? oldTop : Math.max(0, Math.min(top, maxTop));
      if (top === null || Math.abs(oldTop - target) < 1) {
        return {
          available: true,
          top: oldTop,
          maxTop,
          clientHeight: scroller.clientHeight,
          changed: false,
          originalTop: oldTop
        };
      }

      // Cheap signature: rendered row count plus first/last row index.
      const signature = (): string => {
        const rendered = grid.querySelectorAll('[role="row"][aria-rowindex]');
        return `${rendered.length}:${rendered[0]?.getAttribute('aria-rowindex')}:${rendered[rendered.length - 1]?.getAttribute('aria-rowindex')}`;
      };
      const previousSignature = signature();

      const changedPromise = new Promise<boolean>((resolve) => {
        let finished = false;
        const finish = (changed: boolean) => {
          if (finished) return;
          finished = true;
          observer.disconnect();
          clearTimeout(timer);
          resolve(changed);
        };
        const observer = new MutationObserver(() => {
          if (signature() !== previousSignature) finish(true);
        });
        const timer = setTimeout(
          () => finish(signature() !== previousSignature),
          timeoutMs
        );
        observer.observe(grid, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['aria-rowindex', 'row-index']
        });
      });

      scroller.scrollTop = target;
      const changed = await changedPromise;
      return {
        available: true,
        top: scroller.scrollTop,
        maxTop,
        clientHeight: scroller.clientHeight,
        changed,
        originalTop: oldTop
      };
    },
    { top: requestedTop, timeoutMs: SCROLL_CHANGE_TIMEOUT_MS }
  );
}

// Produces a unique row key from Power BI's row index and visible row label.
function rowKey(row: RawRow): string {
  return `${row.rowIndex ?? 'unknown'}:${row.label}`;
}

// Nests rows when hierarchy levels are available; otherwise keeps the flat order.
function buildRows(
  rawRows: RawRow[],
  columnsByIndex: Map<number, TableColumn>
): TableRow[] {
  // Power BI exposes no aria-level; rank distinct row-header indents instead.
  const indents = [
    ...new Set(
      rawRows.flatMap((row) => (row.indent === undefined ? [] : [row.indent]))
    )
  ].sort((left, right) => left - right);
  const rows = [...rawRows]
    .sort((left, right) => (left.rowIndex ?? 0) - (right.rowIndex ?? 0))
    .map((rawRow): TableRow => {
      const level =
        rawRow.level ??
        (rawRow.indent === undefined || indents.length < 2
          ? undefined
          : indents.indexOf(rawRow.indent) + 1);
      const cells: Record<string, TableCell> = {};
      for (const rawCell of rawRow.cells) {
        const column = columnsByIndex.get(rawCell.colIndex);
        if (!column) continue;
        cells[column.id] = {
          value: rawCell.value || null,
          displayValue: rawCell.value
        };
      }
      return {
        id: `row-${rawRow.rowIndex ?? 'unknown'}-${slugify(rawRow.label) || 'row'}`,
        label: rawRow.label,
        ariaRowIndex: rawRow.rowIndex ?? undefined,
        level,
        hasChildren: rawRow.hasChildren,
        isExpanded: rawRow.isExpanded,
        cells
      };
    });

  if (!rows.some((row) => row.level !== undefined)) return rows;

  const roots: TableRow[] = [];
  const ancestors: TableRow[] = [];
  for (const row of rows) {
    if (row.level === undefined) {
      roots.push(row);
      ancestors.length = 0;
      continue;
    }
    while (
      ancestors.length > 0 &&
      (ancestors[ancestors.length - 1].level ?? -1) >= row.level
    ) {
      ancestors.pop();
    }
    const parent = ancestors[ancestors.length - 1];
    if (parent) {
      parent.children ??= [];
      parent.children.push(row);
    } else {
      roots.push(row);
    }
    ancestors.push(row);
  }
  return roots;
}

// Writes a new dated JSON file with exclusive creation so exports never overwrite.
function writeUniqueJsonFile(name: string, model: TableModel): string {
  fs.mkdirSync(downloadsDir, { recursive: true });
  const safeName = slugify(name) || 'powerbi-table';
  const shortDate = new Date()
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    .toLowerCase()
    .replace(/\s+/g, '-');
  const serialized = `${JSON.stringify(model, null, 2)}\n`;

  for (let sequence = 1; ; sequence += 1) {
    const filePath = path.join(
      downloadsDir,
      `${safeName}-${shortDate}(${sequence}).json`
    );
    try {
      fs.writeFileSync(filePath, serialized, { encoding: 'utf-8', flag: 'wx' });
      return filePath;
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'EEXIST'
      ) {
        continue;
      }
      throw error;
    }
  }
}

// Finds the single Power BI matrix, collects all its rows, and writes a dated JSON file.
export async function extractPowerBiMatrixToJson(
  frame: Frame
): Promise<{ filePath: string; model: TableModel }> {
  const candidates: {
    locator: Locator;
    name: string;
  }[] = [];

  for (const candidateFrame of collectFrames(frame)) {
    const grids = candidateFrame.locator('[role="grid"]');
    const count = await grids.count();
    for (let index = 0; index < count; index += 1) {
      const grid = grids.nth(index);
      // One cheap call: compatibility check plus the visual's name.
      const name = await grid.evaluate((root) => {
        const compatible =
          root.querySelector('[role="gridcell"][aria-colindex]') &&
          root.querySelector('[role="columnheader"][aria-colindex]') &&
          root.querySelector('[role="row"][aria-rowindex]');
        if (!compatible) return null;
        const group = root.closest('[role="group"][aria-roledescription]');
        const labelledText = (group?.getAttribute('aria-labelledby') ?? '')
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
          .filter(Boolean)
          .join(' ');
        return (
          group?.getAttribute('aria-label')?.trim() ||
          labelledText ||
          group?.getAttribute('aria-roledescription')?.trim() ||
          'Power BI Matrix'
        );
      });
      if (name !== null) candidates.push({ locator: grid, name });
    }
  }

  if (candidates.length === 0) {
    throw new Error(
      `No accessible Power BI matrix was found in the report frames (frame url: ${frame.url()}).`
    );
  }
  if (candidates.length > 1) {
    throw new Error(
      `Found ${candidates.length} accessible Power BI matrices; refusing to export an ambiguous visual. ` +
        `Names: ${candidates.map((candidate) => candidate.name).join(', ')}.`
    );
  }

  const target = candidates[0];
  const initialSnapshot = await snapshotMatrix(target.locator);
  const initialRenderedRowCount = initialSnapshot.rows.length;
  const headerRowCount = new Set(
    initialSnapshot.headers.map((header) => header.rowIndex)
  ).size;
  const expectedDataRowCount =
    initialSnapshot.ariaRowCount === undefined
      ? undefined
      : Math.max(0, initialSnapshot.ariaRowCount - headerRowCount);
  const collectedRows = new Map<string, RawRow>();
  const mergeRows = (rows: RawRow[]) => {
    for (const row of rows) {
      if (row.rowIndex === null) {
        throw new Error(
          'A Power BI matrix data row has no aria-rowindex; full-scroll deduplication cannot be verified.'
        );
      }
      collectedRows.set(rowKey(row), row);
    }
  };
  mergeRows(initialSnapshot.rows);

  // Scroll to the top in one call; it also reports the original position.
  let scroll = await scrollGridTo(target.locator, 0);
  const initialScroll = scroll;
  let reachedScrollEnd = false;
  let noProgressIterations = 0;
  let bottomStableCount = 0;
  try {
    if (!scroll.available) {
      reachedScrollEnd =
        expectedDataRowCount === undefined ||
        collectedRows.size >= expectedDataRowCount;
    } else {
      mergeRows((await snapshotMatrix(target.locator)).rows);
      for (
        let iteration = 0;
        iteration < MAX_SCROLL_ITERATIONS;
        iteration += 1
      ) {
        if (
          expectedDataRowCount !== undefined &&
          collectedRows.size >= expectedDataRowCount
        ) {
          reachedScrollEnd = true;
          break;
        }

        scroll = await scrollGridTo(
          target.locator,
          scroll.top + Math.max(1, Math.floor(scroll.clientHeight * 0.5))
        );
        const afterScroll = await snapshotMatrix(target.locator);
        const previousCount = collectedRows.size;
        mergeRows(afterScroll.rows);
        const grew = collectedRows.size > previousCount;
        noProgressIterations = grew ? 0 : noProgressIterations + 1;
        const atBottom = scroll.top >= scroll.maxTop - 1;

        // Scroll height may grow lazily; stop at the bottom only once it is stable.
        const bottomHits = atBottom && !grew ? bottomStableCount + 1 : 0;
        bottomStableCount = bottomHits;
        if (
          atBottom &&
          (bottomHits >= 3 || expectedDataRowCount === undefined)
        ) {
          reachedScrollEnd = true;
          break;
        }
        if (
          !scroll.changed &&
          noProgressIterations >= 3 &&
          expectedDataRowCount !== undefined &&
          collectedRows.size < expectedDataRowCount
        ) {
          throw new Error(
            `Power BI matrix rows did not change while scrolling, but only ${collectedRows.size} of ` +
              `${expectedDataRowCount} declared data rows have been collected.`
          );
        }
      }
    }

    if (!reachedScrollEnd) {
      throw new Error(
        `Power BI matrix extraction exceeded ${MAX_SCROLL_ITERATIONS} scroll iterations before reaching the end.`
      );
    }
    if (
      expectedDataRowCount !== undefined &&
      collectedRows.size < expectedDataRowCount
    ) {
      const seen = new Set(
        [...collectedRows.values()].map((row) => row.rowIndex as number)
      );
      const missing: number[] = [];
      for (
        let index = headerRowCount + 1;
        index <= (initialSnapshot.ariaRowCount ?? 0);
        index += 1
      ) {
        if (!seen.has(index)) missing.push(index);
      }
      throw new Error(
        `Power BI matrix reached the end with ${collectedRows.size} rows, fewer than the ` +
          `${expectedDataRowCount} rows declared by aria-rowcount. ` +
          `Missing aria-rowindex values (first 20 of ${missing.length}): ${missing.slice(0, 20).join(', ')}.`
      );
    }
  } finally {
    if (initialScroll.available) {
      await scrollGridTo(target.locator, initialScroll.originalTop);
    }
  }

  const headerLabels = new Map<number, RawColumnHeader[]>();
  for (const header of initialSnapshot.headers) {
    const entries = headerLabels.get(header.colIndex) ?? [];
    entries.push(header);
    headerLabels.set(header.colIndex, entries);
  }

  const columnIndexes = new Set(
    [...collectedRows.values()].flatMap((row) =>
      row.cells.map((cell) => cell.colIndex)
    )
  );
  const columns: TableColumn[] = [];
  const columnsByIndex = new Map<number, TableColumn>();
  for (const colIndex of [...columnIndexes].sort(
    (left, right) => left - right
  )) {
    const headers = headerLabels.get(colIndex) ?? [];
    const orderedHeaders = [...headers]
      .sort((left, right) => (left.rowIndex ?? 0) - (right.rowIndex ?? 0))
      .map((header) => header.label)
      .filter(Boolean)
      .filter(
        (label, index, labels) => index === 0 || label !== labels[index - 1]
      );
    const label = orderedHeaders.at(-1) ?? `Column ${colIndex}`;
    const column: TableColumn = {
      id: createColumnId(label, colIndex),
      label,
      ariaColIndex: colIndex,
      groupPath: orderedHeaders.slice(0, -1)
    };
    columns.push(column);
    columnsByIndex.set(colIndex, column);
  }

  if (columns.length === 0) {
    throw new Error('The Power BI matrix has no accessible column headers.');
  }

  const rows = buildRows([...collectedRows.values()], columnsByIndex);
  const collapsedRowCount = [...collectedRows.values()].filter(
    (row) => row.hasChildren && row.isExpanded === false
  ).length;
  const virtualized =
    expectedDataRowCount === undefined
      ? null
      : expectedDataRowCount > initialRenderedRowCount;
  const model: TableModel = {
    name: initialSnapshot.name,
    columns,
    rows,
    metadata: {
      extractedAt: new Date().toISOString(),
      initialRenderedRowCount,
      collectedRowCount: collectedRows.size,
      declaredRowCount: initialSnapshot.ariaRowCount,
      declaredColumnCount: initialSnapshot.ariaColCount,
      virtualized,
      reachedScrollEnd,
      complete:
        reachedScrollEnd &&
        (expectedDataRowCount === undefined ||
          collectedRows.size >= expectedDataRowCount),
      collapsedRowCount
    }
  };
  const filePath = writeUniqueJsonFile(model.name, model);
  return { filePath, model };
}
