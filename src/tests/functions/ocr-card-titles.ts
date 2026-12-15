import type { Frame, Page } from '@playwright/test';
import { createWorker, type Worker } from 'tesseract.js';
import type { OcrCard, OcrTable } from '../model/kpi.model';
import { TITLE_BAR_HEIGHT_PX } from '../model/kpi.model';

// Upscales and thresholds a strip into black-on-white text for Tesseract.
// lightText: true for white-on-purple title bars, false for dark-on-light labels.
async function preprocess(
  page: Page,
  png: Buffer,
  lightText: boolean
): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ b64, light }: { b64: string; light: boolean }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const scale = 4;
      const canvas = document.createElement('canvas');
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < data.data.length; i += 4) {
        const gray =
          0.299 * data.data[i] +
          0.587 * data.data[i + 1] +
          0.114 * data.data[i + 2];
        const isText = light ? gray > 170 : gray < 140;
        const value = isText ? 0 : 255;
        data.data[i] = data.data[i + 1] = data.data[i + 2] = value;
        data.data[i + 3] = 255;
      }
      ctx.putImageData(data, 0, 0);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { b64: png.toString('base64'), light: lightText }
  );
  return Buffer.from(base64, 'base64');
}

interface Clip {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Screenshots a region and returns the non-empty OCR lines.
async function readLines(
  page: Page,
  worker: Worker,
  clip: Clip,
  options: { lightText: boolean; singleLine: boolean }
): Promise<string[]> {
  if (clip.width < 8 || clip.height < 4) return [];
  await worker.setParameters({
    tessedit_pageseg_mode: (options.singleLine ? '7' : '6') as never
  });
  const png = await page.screenshot({ clip });
  const { data } = await worker.recognize(
    await preprocess(page, png, options.lightText)
  );
  return data.text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(isReadable);
}

// Waits until the element stops moving (smooth scrolling / animations) so the clip matches what is on screen.
async function stableBox(
  page: Page,
  target: ReturnType<Frame['locator']>
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  let previous = await target.boundingBox();
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await page.waitForTimeout(100);
    const current = await target.boundingBox();
    if (
      current &&
      previous &&
      current.x === previous.x &&
      current.y === previous.y
    ) {
      return current;
    }
    previous = current;
  }
  return previous;
}

// OCR of gradients and borderlines yields junk like "EEE I'm ———"; keep only lines that are mostly letters/digits.
function isReadable(line: string): boolean {
  const useful = (line.match(/[A-Za-z0-9]/g) ?? []).length;
  return line.length >= 3 && useful / line.length >= 0.6;
}

// The title strip sits just above the visual; a clipped screenshot only sees what is on screen, so scroll first.
async function titleStrip(
  page: Page,
  target: ReturnType<Frame['locator']>,
  barHeight: number
): Promise<Clip | null> {
  await target.evaluate((el) =>
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  );
  const box = await stableBox(page, target);
  if (!box) return null;
  return {
    x: box.x,
    y: Math.max(0, box.y - barHeight),
    width: box.width,
    height: barHeight
  };
}

// Reads card titles, subtitles and reference labels, and table titles, straight from the rendered screen.
export async function ocrReport(
  page: Page,
  frame: Frame,
  barHeight = TITLE_BAR_HEIGHT_PX
): Promise<{ cards: OcrCard[]; tables: OcrTable[] }> {
  const worker = await createWorker('eng');
  const cards: OcrCard[] = [];
  const tables: OcrTable[] = [];
  try {
    const cardLocators = frame.locator('.visual-cardVisual');
    for (let i = 0; i < (await cardLocators.count()); i += 1) {
      const card = cardLocators.nth(i);
      const firstLabel = (
        await card
          .locator('h4')
          .first()
          .innerText()
          .catch(() => '')
      ).trim();
      if (!firstLabel) continue;
      const strip = await titleStrip(page, card, barHeight);
      if (!strip) continue;

      // First line is the big title; extra lines of a real sentence length are the subtitle.
      const lines = await readLines(page, worker, strip, {
        lightText: true,
        singleLine: false
      });
      const subtitle = lines
        .slice(1)
        .filter((line) => line.length >= 8)
        .join(' ');

      // Reference labels (e.g. "GiLC vs POV:") sit left of their value, with no text in the DOM.
      const cardBox = await card.boundingBox();
      const referenceLabels: string[] = [];
      const refs = card.locator('.referenceTextArea');
      for (let r = 0; r < (await refs.count()); r += 1) {
        const valueBox = await refs
          .nth(r)
          .locator('.value')
          .boundingBox()
          .catch(() => null);
        if (!cardBox || !valueBox) {
          referenceLabels.push('');
          continue;
        }
        const labelLines = await readLines(
          page,
          worker,
          {
            x: cardBox.x,
            y: valueBox.y - 2,
            width: valueBox.x - cardBox.x - 2,
            height: valueBox.height + 4
          },
          { lightText: false, singleLine: true }
        );
        referenceLabels.push(labelLines.join(' ').replace(/:\s*$/, '').trim());
      }
      cards.push({ firstLabel, title: lines[0] ?? '', subtitle, referenceLabels });
    }

    const tableLocators = frame.locator('.visual-pivotTable');
    for (let i = 0; i < (await tableLocators.count()); i += 1) {
      const table = tableLocators.nth(i);
      const firstHeader = (
        await table
          .locator('[role="columnheader"][aria-colindex]:not([aria-colindex="1"])')
          .first()
          .innerText()
          .catch(() => '')
      )
        .replace(/\s+/g, ' ')
        .trim();
      const strip = await titleStrip(page, table, barHeight);
      if (!firstHeader || !strip) continue;
      const lines = await readLines(page, worker, strip, {
        lightText: true,
        singleLine: true
      });
      tables.push({ firstHeader, title: lines[0] ?? '' });
    }
  } finally {
    await worker.terminate();
  }
  return { cards, tables };
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Levenshtein-based similarity in [0, 1].
export function similarity(a: string, b: string): number {
  const x = normalize(a);
  const y = normalize(b);
  if (!x && !y) return 1;
  const row = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= y.length; j += 1) {
      const tmp = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        prev + (x[i - 1] === y[j - 1] ? 0 : 1)
      );
      prev = tmp;
    }
  }
  return 1 - row[y.length] / Math.max(x.length, y.length);
}
