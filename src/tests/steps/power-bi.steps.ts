import { Given, Then } from '@cucumber/cucumber';
import fs from 'fs';
import path from 'path';
import type { Frame, Page, Locator } from '@playwright/test';
import { createWorker } from 'tesseract.js';
import type { CustomWorld } from '../support/world';

const growthEngineURL =
  'https://360vn.preprod.accenture.com/home/report/growth-engine-dashboard?Id=136';
const downloadsDir = path.resolve(process.cwd(), 'downloads');

Given('I open the Growth Engine URL', async function (this: CustomWorld) {
  await this.page!.goto(growthEngineURL);
});

/**
 * Locates the Power BI report iframe and waits for its internal loading
 * spinner to disappear, indicating the embedded report has finished
 * fetching/rendering its data. This is a stronger readiness signal than the
 * outer page's "load" event, since Power BI keeps persistent connections
 * open for live data and renders its content asynchronously inside the
 * iframe after the outer page has already loaded.
 *
 * Fails loudly (throws) if the spinner never disappears, instead of
 * silently continuing - a silent continue previously caused downstream
 * extraction steps to capture the loading spinner itself as "data" without
 * any indication of failure. A screenshot is saved for diagnostics whenever
 * the wait times out.
 */
async function waitForDashboardReportReady(page: Page, timeoutMs = 120 * 1000) {
  // Wait for at least one iframe to be attached to the page before searching.
  await page.waitForSelector('iframe', { state: 'attached' });

  // Try to find a PowerBI-looking iframe by common URL fragments,
  // falling back to the first iframe on the page if none match.
  const powerBiSrcFragments = ['powerbi.com', 'reportEmbed', '/report/'];
  let frameHandle = null;
  for (const fragment of powerBiSrcFragments) {
    frameHandle = await page.$(`iframe[src*="${fragment}"]`);
    if (frameHandle) break;
  }
  if (!frameHandle) {
    frameHandle = await page.$('iframe');
  }

  const frame = await frameHandle?.contentFrame();
  if (!frame) throw new Error('PowerBI iframe not found');

  // Wait for the "Power BI loading" spinner to disappear before proceeding.
  // Its presence means the report visuals haven't rendered yet.
  const loadingImg = frame.locator(
    'img[alt="Power BI loading"], img[title="Power BI loading"]',
  );
  try {
    await loadingImg.waitFor({ state: 'detached', timeout: timeoutMs });
  } catch (error) {
    fs.mkdirSync(downloadsDir, { recursive: true });
    const screenshotPath = path.join(
      downloadsDir,
      `powerbi-load-timeout-${Date.now()}.png`,
    );
    try {
      await page.screenshot({ path: screenshotPath, fullPage: true });
    } catch {
      // Best-effort diagnostic only; ignore screenshot failures.
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Power BI report loading spinner did not disappear within ${timeoutMs}ms (frame url: ${frame.url()}). ` +
        `Report data likely never rendered. Diagnostic screenshot saved to: ${screenshotPath}. Original error: ${reason}`,
    );
  }

  return frame;
}

/**
 * Builds a unique, collision-free CSV path inside `downloadsDir` for the
 * given base file name, appending `-1`, `-2`, etc. when a file of that name
 * already exists. Runs synchronously (fs.readdirSync) since callers need
 * the final path before proceeding, and the downloads directory listing is
 * small/local, so the sync read has negligible cost while avoiding the
 * unawaited-callback race and directory-existence bugs of an async version.
 *
 * @param baseName File name without extension (e.g. "powerbi-dom-export").
 * @returns Absolute path to a CSV file that does not yet exist.
 */
function getUniqueCsvPath(baseName: string): string {
  fs.mkdirSync(downloadsDir, { recursive: true });
  let candidate = `${baseName}.csv`;
  let suffix = 1;
  while (fs.existsSync(path.join(downloadsDir, candidate))) {
    candidate = `${baseName}-${suffix}.csv`;
    suffix += 1;
  }
  return path.join(downloadsDir, candidate);
}

/**
 * Escapes a single CSV field per RFC 4180: wraps the value in double quotes
 * and doubles any embedded quote characters. Applied to every OCR-derived
 * field before writing, since recognized text may unpredictably contain
 * commas, quotes, or newlines that would otherwise corrupt the CSV structure
 * (a form of output/data-integrity hardening, not just formatting).
 */
function toCsvField(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/**
 * Screen-based data-capture path for Power BI visuals: since this test
 * account has no "Export data" permission, the underlying data model can
 * never be reached, so this captures only what is visible on screen. Each
 * visual container is screenshotted individually (cropped, not full-page,
 * to keep OCR input focused and reduce noise/misreads) and run through
 * Tesseract OCR, and the recognized text is written to CSV as one row per
 * visual.
 *
 * This is inherently a best-effort, lower-accuracy approach - recognized
 * values should be treated as human-reviewable text, not guaranteed-accurate
 * structured data. Prefer `extractVisualDataViaDom` whenever the visual
 * renders its labels/values as real DOM text (see that function's docstring
 * for details); OCR is only needed for chart-type visuals with no
 * accessible text.
 *
 * Resource note: a single shared Tesseract worker is created and terminated
 * once per call (not per visual) to avoid the overhead of repeatedly
 * spinning up OCR engine instances, and temporary per-visual screenshots are
 * deleted after recognition to avoid leaving stray image files behind.
 */
async function extractVisualDataViaOcr(
  frame: Frame,
  page: Page,
  destinationPath: string,
) {
  const visualSelectors = [
    '[data-testid="visual-container"]',
    '.visualContainer',
    '.visualContainerModern',
    '.visual-container-component',
    '.visualContainerHost',
    'visual-container-repeat',
    '[role="figure"]',
    '[role="group"][aria-label]',
  ].join(', ');

  const candidateFrames = [frame, ...frame.childFrames()];
  let visuals: Locator | null = null;
  let visualCount = 0;
  for (const candidateFrame of candidateFrames) {
    const candidate = candidateFrame.locator(visualSelectors);
    const count = await candidate.count().catch(() => 0);
    if (count > 0) {
      visuals = candidate;
      visualCount = count;
      break;
    }
  }

  if (!visuals || visualCount === 0) {
    fs.mkdirSync(downloadsDir, { recursive: true });
    const screenshotPath = path.join(
      downloadsDir,
      `powerbi-no-visual-ocr-${Date.now()}.png`,
    );
    try {
      await page.screenshot({ path: screenshotPath, fullPage: true });
    } catch {
      // Best-effort diagnostic only; ignore screenshot failures.
    }
    throw new Error(
      'No Power BI visual containers found to OCR. ' +
        `Diagnostic screenshot: ${screenshotPath}. Frame URL: ${frame.url()}.`,
    );
  }

  const worker = await createWorker('eng');
  const rows: string[] = ['Visual Index,Recognized Text'];

  try {
    for (let index = 0; index < visualCount; index += 1) {
      const visual = visuals.nth(index);
      await visual.scrollIntoViewIfNeeded().catch(() => {
        // Some visuals may be off-screen/hidden; skip scroll on failure
        // and still attempt to capture whatever is currently rendered.
      });

      const tempImagePath = path.join(
        downloadsDir,
        `powerbi-visual-${index}-${Date.now()}.png`,
      );
      try {
        await visual.screenshot({ path: tempImagePath });
      } catch {
        // Visual may be detached/not visible (e.g. a hidden tooltip
        // container matched by a broad selector); skip it rather than
        // failing the whole extraction run.
        continue;
      }

      try {
        const { data } = await worker.recognize(tempImagePath);
        const recognizedText = data.text.replace(/\s+/g, ' ').trim();
        if (recognizedText.length > 0) {
          rows.push(`${index},${toCsvField(recognizedText)}`);
        }
      } finally {
        // Clean up the temporary per-visual screenshot regardless of
        // OCR outcome, to avoid accumulating image files on disk.
        fs.rm(tempImagePath, { force: true }, () => {});
      }
    }
  } finally {
    // Always release the OCR worker's resources (WASM/worker thread),
    // even if recognition throws partway through.
    await worker.terminate();
  }

  fs.mkdirSync(downloadsDir, { recursive: true });
  fs.writeFileSync(destinationPath, rows.join('\n'), 'utf-8');
}

/**
 * Preferred screen-based data-capture path for Power BI visuals: since this
 * test account has no "Export data" permission, this reads text directly
 * from the DOM instead of screenshotting + OCR-ing each visual.
 *
 * Rationale (confirmed via a captured DOM dump of a live report,
 * downloads/scratch.html): Power BI's "modern" visuals (cards, matrix/pivot
 * tables, multi-row cards, slicers, text boxes) render their labels and
 * values as real text nodes inside `<div>`/`<h4>`/`<p>`/`<span>` elements
 * (e.g. `.content.text`, `.pivotTableCellNoWrap`, `.slicer-restatement`,
 * `.textbox`) - not onto an HTML `<canvas>` bitmap. Only chart-type visuals
 * (bar/line/etc., typically SVG-based `<g class="tile">` shapes) lack
 * readable text this way. Given that, extracting `innerText`/`textContent`
 * from each visual container is strictly better than OCR for text-bearing
 * visuals: it is exact (no misreads), far faster, and uses negligible CPU
 * compared to running Tesseract per visual (a meaningful green-software
 * improvement, since OCR is by far the most compute/memory-intensive step
 * in the OCR fallback).
 *
 * This is still a best-effort fallback: chart visuals with no text content
 * will yield an empty/near-empty string and are better served by
 * `extractVisualDataViaOcr`.
 */
async function extractVisualDataViaDom(
  frame: Frame,
  page: Page,
  destinationPath: string,
) {
  const visualSelectors = [
    '[data-testid="visual-container"]',
    '.visualContainer',
    '.visualContainerModern',
    '.visual-container-component',
    '.visualContainerHost',
    'visual-container-repeat',
    '[role="figure"]',
    '[role="group"][aria-label]',
  ].join(', ');

  const candidateFrames = [frame, ...frame.childFrames()];
  let visuals: Locator | null = null;
  let visualCount = 0;
  for (const candidateFrame of candidateFrames) {
    const candidate = candidateFrame.locator(visualSelectors);
    const count = await candidate.count().catch(() => 0);
    if (count > 0) {
      visuals = candidate;
      visualCount = count;
      break;
    }
  }

  if (!visuals || visualCount === 0) {
    fs.mkdirSync(downloadsDir, { recursive: true });
    const screenshotPath = path.join(
      downloadsDir,
      `powerbi-no-visual-dom-${Date.now()}.png`,
    );
    try {
      await page.screenshot({ path: screenshotPath, fullPage: true });
    } catch {
      // Best-effort diagnostic only; ignore screenshot failures.
    }
    throw new Error(
      'No Power BI visual containers found to read text from. ' +
        `Diagnostic screenshot: ${screenshotPath}. Frame URL: ${frame.url()}.`,
    );
  }

  const rows: string[] = ['Visual Index,Extracted Text'];
  for (let index = 0; index < visualCount; index += 1) {
    const visual = visuals.nth(index);
    // innerText (rather than textContent) approximates what a sighted
    // user would actually read: it collapses hidden/`display:none`
    // elements (e.g. the many Angular `<!---->` comment placeholders
    // and offscreen tooltip text seen throughout Power BI's markup) and
    // normalizes rendered whitespace/line breaks.
    const rawText = await visual.innerText().catch(() => '');
    const cleanedText = rawText.replace(/\s+/g, ' ').trim();
    if (cleanedText.length > 0) {
      rows.push(`${index},${toCsvField(cleanedText)}`);
    }
  }

  fs.mkdirSync(downloadsDir, { recursive: true });
  fs.writeFileSync(destinationPath, rows.join('\n'), 'utf-8');
}

// Generated by GitHub Copilot - Sep-21-2026
Then(
  'I wait for the dashboard report to finish loading',
  { timeout: 150 * 1000 },
  async function (this: CustomWorld) {
    await waitForDashboardReportReady(this.page!);
  },
);

// Generated by GitHub Copilot - Sep-22-2026
// OCR-based screen capture: use only for chart-type visuals with no
// accessible DOM text. Prefer "I extract dashboard data via DOM to CSV"
// whenever possible - see extractVisualDataViaOcr() for accuracy caveats.
Then(
  'I extract dashboard data via OCR to CSV',
  { timeout: 180 * 1000 },
  async function (this: CustomWorld) {
    const frame = await waitForDashboardReportReady(this.page!);
    const filePath = path.join(downloadsDir, 'powerbi-ocr-export.csv');
    fs.mkdirSync(downloadsDir, { recursive: true });

    await extractVisualDataViaOcr(frame, this.page!, filePath);
    console.log(`OCR-extracted CSV saved to: ${filePath}`);
  },
);

// Generated by GitHub Copilot - Sep-22-2026
// Preferred extraction step: this test account has no "Export data"
// permission, so all data comes from what's visible on screen. Power BI's
// text-bearing visuals (cards, matrix/pivot tables, slicers, text boxes)
// expose their labels/values as real DOM text, so reading it directly is
// faster and exact - no OCR misreads, no per-visual screenshot + Tesseract
// overhead.
Then(
  'I extract dashboard data via DOM to CSV',
  { timeout: 150 * 1000 },
  async function (this: CustomWorld) {
    const frame = await waitForDashboardReportReady(this.page!);
    const filePath = getUniqueCsvPath('powerbi-dom-export');

    await extractVisualDataViaDom(frame, this.page!, filePath);
    console.log(`DOM-extracted CSV saved to: ${filePath}`);
  },
);
