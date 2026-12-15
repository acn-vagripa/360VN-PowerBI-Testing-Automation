import fs from 'fs';
import path from 'path';
import type { Frame } from '@playwright/test';
import type {
  CardContent,
  ContentModel,
  KpiLabel,
  KpiMetric,
  KpiModel,
  KpiValue,
  TableContent,
  RawKpiVisual,
  RawKpiImage,
  RawKpiCell,
  RawKpiGrid,
  ExtractKpiOptions
} from '../model/kpi.model.ts';

import {
  NOISE_PATTERN,
  VALUE_PATTERN,
  LOOSE_VALUE_PATTERN,
  RENDER_TIMEOUT_MS
} from '../model/kpi.model.ts';
import type { TableModel } from '../model/table.model.ts';
import { downloadsDir } from '../support/utility.ts';

function collectFrames(frame: Frame): Frame[] {
  return [frame, ...frame.childFrames().flatMap(collectFrames)];
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function cleanText(text: string): string {
  return text.replace(NOISE_PATTERN, ' ').replace(/\s+/g, ' ').trim();
}

// Reads every visual container in one frame: text, ARIA label and image labels (with a content hash).
async function snapshotVisuals(frame: Frame): Promise<RawKpiVisual[]> {
  return frame.evaluate(async () => {
    const toHex = (buffer: ArrayBuffer): string =>
      [...new Uint8Array(buffer)]
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');

    const hashImage = async (img: HTMLImageElement): Promise<string | null> => {
      try {
        const response = await fetch(img.src);
        const digest = await crypto.subtle.digest(
          'SHA-256',
          await response.arrayBuffer()
        );
        return toHex(digest);
      } catch {
        return null;
      }
    };

    const visuals: RawKpiVisual[] = [];
    // Leaf visuals only: skip containers that wrap other visual containers.
    const containers = [
      ...document.querySelectorAll('[data-automation-type="visualContainer"]')
    ].filter(
      (el) =>
        el.querySelector('[data-automation-type="visualContainer"]') === null
    );

    for (const container of containers) {
      const content: HTMLElement =
        container.querySelector<HTMLElement>('.visualContent') ??
        (container as HTMLElement);
      const inner = content.querySelector('.visual');
      const className = inner?.className ?? '';
      // The new card visual is itself role="grid", so check the visual class before the grid role.
      const kind: RawKpiVisual['kind'] = className.includes('visual-cardVisual')
        ? 'card'
        : className.includes('visual-pivotTable') || className.includes('visual-tableEx')
          ? 'grid'
          : className.includes('visual-multiRowCard')
            ? 'multirow'
            : className.includes('visual-textbox')
              ? 'textbox'
              : className.includes('visual-actionButton')
                ? 'button'
                : className.includes('slicer') || className.includes('Slicer')
                  ? 'slicer'
                  : content.querySelector('[role="grid"]')
                    ? 'grid' : 'other';
      // Buttons and slicers never reach the output; skip their text/image work on every poll.
      if (kind === 'button' || kind === 'slicer') continue;
      const readImages = async (root: Element): Promise<RawKpiImage[]> => {
        const found: RawKpiImage[] = [];
        for (const img of root.querySelectorAll<HTMLImageElement>('img')) {
          if (img.classList.contains('backgroundImage')) continue;
          found.push({
            src: img.getAttribute('src'),
            alt: img.getAttribute('alt') ?? img.getAttribute('title'),
            // Hash only when the image has no alt/title text to label it.
            hash:
              img.src && !(img.getAttribute('alt') ?? img.getAttribute('title'))
                ? await hashImage(img)
                : null
          });
        }
        return found;
      };
      const textOf = (el: Element | null): string =>
        ((el as HTMLElement | null)?.innerText || el?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim();
      const cells: RawKpiCell[] = [];
      if (kind === 'card') {
        for (const cell of content.querySelectorAll(
          '.small-multiples-grid-cell-content'
        )) {
          const heads = [...cell.querySelectorAll('h4')];
          const values = [...cell.querySelectorAll('p')];
          // Reference rows (e.g. "N/A", "(720)bps") live in span.referenceTextArea; their label is not in the DOM.
          const extras: { label: string; value: string }[] = [];
          for (const ref of cell.querySelectorAll('.referenceTextArea')) {
            const value = textOf(ref.querySelector('.value'));
            if (!value) continue;
            extras.push({
              label: textOf(ref.querySelector('.title')).replace(/:\s*$/, ''),
              value
            });
          }
          cells.push({
            extras,
            label: textOf(heads[0] ?? null),
            value: textOf(values[0] ?? null),
            ariaLabel: cell.getAttribute('aria-label'),
            images: await readImages(cell)
          });
        }
      }
      let grid: RawKpiGrid | undefined;
      const gridEl =
        kind === 'grid' ? content.querySelector('[role="grid"]') : null;
      if (gridEl) {
        const num = (el: Element, attr: string): number | null => {
          const n = Number(el.getAttribute(attr));
          return el.hasAttribute(attr) && Number.isFinite(n) ? n : null;
        };
        grid = {
          headers: [
            ...gridEl.querySelectorAll('[role="columnheader"][aria-colindex]')
          ].map((h) => ({
            colIndex: num(h, 'aria-colindex') ?? 0,
            label: textOf(h)
          })),
          rows: [...gridEl.querySelectorAll('[role="row"]')]
            .filter((r) =>
              r.querySelector('[role="rowheader"], [role="gridcell"]')
            )
            .map((r) => ({
              rowIndex: num(r, 'aria-rowindex'),
              label: textOf(r.querySelector('[role="rowheader"]')),
              cells: [
                ...r.querySelectorAll('[role="gridcell"][aria-colindex]')
              ].map((c) => ({
                colIndex: num(c, 'aria-colindex') ?? 0,
                value: textOf(c)
              }))
            })),
          rowCount: num(gridEl, 'aria-rowcount'),
          colCount: num(gridEl, 'aria-colcount')
        };
      }
      const titleEl = container.querySelector(
        '.visualTitle, [class*="visualTitle"], [data-testid="visual-title"], .vcHeader .title, [role="heading"]:not(h4)'
      );
      visuals.push({
        grid,
        title: textOf(titleEl),
        kind,
        // Only the container's own label; descendant labels are UI chrome (e.g. "Scroll up").
        ariaLabel: container.getAttribute('aria-label')?.trim() || null,
        text:
          (content as HTMLElement).innerText?.trim() ||
          content.textContent ||
          (container as HTMLElement).innerText ||
          '',
        images: kind === 'grid' ? [] : await readImages(content),
        cells
      });
    }
    return visuals;
  });
}

function parseValue(raw: string): KpiValue {
  const negative = raw.startsWith('(');
  const unit: KpiValue['unit'] = /bps/i.test(raw)
    ? 'bps'
    : raw.includes('%')
      ? 'percent'
      : raw.includes('$')
        ? 'currency'
        : 'number';
  let numeric = Number.parseFloat(raw.replace(/[^0-9.]/g, ''));
  if (Number.isNaN(numeric)) return { raw, numeric: null, unit: 'text' };
  if (/M$/i.test(raw)) numeric *= 1_000_000;
  else if (/K$/i.test(raw)) numeric *= 1_000;
  return { raw, numeric: negative ? -numeric : numeric, unit };
}

// Splits "Label 12% Label2 (3.4%)" into label/value pairs; the text before a value is its label.
function tokenize(
  text: string,
  pattern: RegExp
): { label: string; raw: string }[] {
  const pairs: { label: string; raw: string }[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    pairs.push({
      label: text
        .slice(lastIndex, index)
        .replace(/\(%\)\s*$/, '')
        .trim(),
      raw: match[0].trim()
    });
    lastIndex = index + match[0].length;
  }
  return pairs;
}

function imageLabel(
  image: RawKpiImage,
  known: Record<string, string>
): KpiLabel {
  const base = {
    src: image.src ?? undefined,
    alt: image.alt ?? undefined,
    hash: image.hash ?? undefined
  };
  if (image.alt?.trim()) {
    return { text: image.alt.trim(), source: 'aria-label', image: base };
  }
  const mapped = image.hash ? known[image.hash] : undefined;
  if (mapped) return { text: mapped, source: 'image-hash', image: base };
  return { text: '', source: 'unknown', image: base };
}

// Labels supplied by the caller (the Cucumber feature); the extractor holds no hard-coded names.
type DeclaredLabels = Required<
  Pick<ExtractKpiOptions, 'cardTitles' | 'cardSubtitles' | 'referenceLabels' | 'tableTitles'>
>;

// Builds a card straight from structured cells (label <h4> + value <p>), no regex guessing.
function buildCellCard(
  visual: RawKpiVisual,
  known: Record<string, string>,
  declared: DeclaredLabels
): CardContent | null {
  const metrics: KpiMetric[] = [];
  let refCount = 0; // reference rows are numbered across the whole card, in DOM order
  for (const [index, cell] of visual.cells.entries()) {
    // aria-label looks like "Sales, $7,178M card"; use it when the h4/p are empty.
    const aria = /^(.*),\s*(.*?)\s+card$/i.exec(cell.ariaLabel ?? '');
    const value = cell.value || aria?.[2] || '';
    if (!value) continue;
    const text = cell.label || '';
    let label: KpiLabel;
    if (text) {
      label = { text, source: 'text' };
    } else if (cell.images.length > 0) {
      label = imageLabel(cell.images[0], known);
    } else if (aria?.[1]) {
      label = { text: aria[1].trim(), source: 'aria-label' };
    } else {
      label = { text: '', source: 'unknown' };
    }
    if (!label.text) label.text = `Value ${index + 1}`;
    metrics.push({ label, value: parseValue(value) });
    for (const extra of cell.extras) {
      const cardKey = metrics[0].label.text;
      const mapped = declared.referenceLabels[cardKey]?.[refCount];
      refCount += 1;
      metrics.push({
        label: {
          text: extra.label || mapped || `${cardKey} reference ${refCount}`,
          source: 'text'
        },
        value: parseValue(extra.value)
      });
    }
  }
  if (metrics.length === 0) return null;
  const firstLabel = metrics[0].label.text;
  const subtitle = declared.cardSubtitles[firstLabel];
  return {
    type: 'card',
    data: {
      area: visual.title || declared.cardTitles[firstLabel] || firstLabel,
      ...(subtitle ? { subtitle } : {}),
      metrics
    }
  };
}
function buildCard(
  visual: RawKpiVisual,
  known: Record<string, string>,
  pattern: RegExp,
  declared: DeclaredLabels
): CardContent | null {
  if (visual.cells.length > 0) return buildCellCard(visual, known, declared);
  const cleaned = cleanText(visual.text);
  const pairs = tokenize(cleaned, pattern);
  if (pairs.length === 0) return null;

  const images = [...visual.images];
  const metrics: KpiMetric[] = pairs.map((pair, index) => {
    let label: KpiLabel;
    if (pair.label) {
      label = { text: pair.label, source: 'text' };
    } else if (images.length > 0) {
      // Label is an image: consume images in DOM order for label-less values.
      label = imageLabel(images.shift() as RawKpiImage, known);
    } else {
      label = { text: '', source: 'unknown' };
    }
    if (!label.text) label.text = `Value ${index + 1}`;
    return { label, value: parseValue(pair.raw) };
  });

  const area = visual.title
    ? visual.title
    : visual.ariaLabel && !/^page navigation/i.test(visual.ariaLabel)
      ? visual.ariaLabel
      : metrics[0].label.text;
  return { type: 'card', data: { area, metrics } };
}

function buildTable(
  visual: RawKpiVisual,
  titles: Record<string, string>
): TableContent | null {
  const grid = visual.grid;
  if (!grid || grid.rows.length === 0) return null;
  // colIndex 1 is the row-header column; data columns start at 2.
  const headers = grid.headers.filter((h) => h.colIndex > 1 && h.label);
  const columns = headers.map((h) => ({
    id: `${slugify(h.label) || 'column'}-${h.colIndex}`,
    label: h.label,
    ariaColIndex: h.colIndex,
    groupPath: []
  }));
  const rows = grid.rows.map((row, index) => {
    const byCol = new Map(row.cells.map((c) => [c.colIndex, c.value]));
    return {
      id: `${slugify(row.label) || 'row'}-${index}`,
      label: row.label,
      ariaRowIndex: row.rowIndex ?? undefined,
      cells: Object.fromEntries(
        columns.flatMap((column) => {
          const value = byCol.get(column.ariaColIndex);
          return value === undefined
            ? []
            : [[column.id, { value, displayValue: value }]];
        })
      )
    };
  });
  const name =
    titles[columns[0]?.label ?? ''] ||
    visual.title ||
    columns[0]?.label ||
    'Table';
  const data: TableModel = {
    name,
    columns,
    rows,
    metadata: {
      extractedAt: new Date().toISOString(),
      initialRenderedRowCount: grid.rows.length,
      collectedRowCount: grid.rows.length,
      declaredRowCount: grid.rowCount ?? undefined,
      declaredColumnCount: grid.colCount ?? undefined,
      virtualized: null,
      reachedScrollEnd: true,
      complete: true,
      collapsedRowCount: 0
    }
  };
  return { type: 'table', data };
}
function writeUniqueJsonFile(name: string, model: KpiModel): string {
  fs.mkdirSync(downloadsDir, { recursive: true });
  const safeName = slugify(name) || 'powerbi-kpi';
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

// Reads the KPI visuals (text boxes, cards, image labels) from the report frames and writes a dated JSON file.
export async function extractPowerBiKpiToJson(
  frame: Frame,
  options: ExtractKpiOptions = {}
): Promise<{ filePath: string; model: KpiModel }> {
  const known = options.knownImageLabels ?? {};
  const declared: DeclaredLabels = {
    cardTitles: options.cardTitles ?? {},
    cardSubtitles: options.cardSubtitles ?? {},
    referenceLabels: options.referenceLabels ?? {},
    tableTitles: options.tableTitles ?? {}
  };
  const tableTitles = declared.tableTitles;

  // Visuals render lazily after a page switch, so poll until the card cells have values (or time out).
  const deadline = Date.now() + RENDER_TIMEOUT_MS;
  let visuals: RawKpiVisual[] = [];
  for (;;) {
    visuals = (
      await Promise.all(collectFrames(frame).map(snapshotVisuals))
    ).flat();
    const cards = visuals.filter((visual) => visual.kind === 'card');
    const grids = visuals.filter((visual) => visual.kind === 'grid');
    const rendered =
      cards.length > 0 &&
      cards.every((visual) =>
        visual.cells.some((cell) => cell.value || cell.ariaLabel)
      ) &&
      grids.every((visual) => (visual.grid?.rows.length ?? 0) > 0);
    if (rendered || Date.now() >= deadline) break;
    await frame.waitForTimeout(500);
  }
  if (visuals.length === 0) {
    throw new Error(
      `No Power BI visuals were found in the report frames (frame url: ${frame.url()}).`
    );
  }

  const textboxes = visuals
    .filter((visual) => visual.kind === 'textbox' || visual.kind === 'multirow')
    .map((visual) => cleanText(visual.text))
    .filter(Boolean);
  const header =
    textboxes.find((text) => !/^time period/i.test(text)) ?? 'Power BI KPI';
  const subheader = textboxes.find((text) => /^time period/i.test(text)) ?? '';

  const collect = (pattern: RegExp): ContentModel[] => {
    const result: ContentModel[] = [];
    const seen = new Set<string>();
    for (const visual of visuals) {
      // Buttons are navigation chrome; grids are handled by the matrix extractor.
      if (
        ['button', 'grid', 'slicer', 'multirow'].includes(visual.kind) ||
        (visual.kind === 'textbox' && visual.cells.length === 0)
      )
        continue;
      const cleaned = cleanText(visual.text);
      if (visual.kind === 'textbox' && cleaned.search(pattern) === -1) continue;
      const key = `${cleaned}|${visual.images.map((image) => image.hash).join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const card = buildCard(visual, known, pattern, declared);
      if (card) result.push(card);
    }
    return result;
  };
  let content = collect(VALUE_PATTERN);
  if (content.length === 0) content = collect(LOOSE_VALUE_PATTERN);
  if (content.length === 0) {
    // Dump what was actually read so the patterns/selectors can be adjusted.
    fs.mkdirSync(downloadsDir, { recursive: true });
    const debugPath = path.join(
      downloadsDir,
      `powerbi-kpi-debug-${Date.now()}.json`
    );
    fs.writeFileSync(
      debugPath,
      JSON.stringify(
        visuals.map((visual) => ({
          kind: visual.kind,
          ariaLabel: visual.ariaLabel,
          text: cleanText(visual.text).slice(0, 300),
          images: visual.images.length,
          cells: visual.cells
        })),
        null,
        2
      ),
      'utf-8'
    );
    throw new Error(
      `No KPI values were recognised in the Power BI report (${visuals.length} visuals read). Debug dump: ${debugPath}`
    );
  }
  const seenTables = new Set<string>();
  for (const visual of visuals) {
    if (visual.kind !== 'grid') continue;
    const table = buildTable(visual, tableTitles);
    if (!table) continue;
    const key = JSON.stringify(table.data.rows.map((r) => [r.label, r.cells]));
    if (seenTables.has(key)) continue;
    seenTables.add(key);
    content.push(table);
  }
  const model: KpiModel = { header, subheader, content };
  const filePath = writeUniqueJsonFile(header, model);
  return { filePath, model };
}
