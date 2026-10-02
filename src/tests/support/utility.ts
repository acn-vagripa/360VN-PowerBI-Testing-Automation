import path from 'path';
import fs from 'fs';
import { Frame, Locator, Page } from '@playwright/test';
import { createWorker } from 'tesseract.js';
import dotenv from 'dotenv';
dotenv.config();

export const username: string = process.env.UAT_USERNAME || 'username';
export const password: string = process.env.UAT_PASSWORD || 'password';
export const uatUrl: string = process.env.UAT_URL || 'https://uat.example.com';
export const prodUrl: string =
  process.env.PROD_URL || 'https://prod.example.com';

export const downloadsDir = path.resolve(process.cwd(), 'downloads');
export async function waitForDashboardReportReady(
  page: Page,
  timeoutMs = 120 * 1000,
) {
  // Wait for at least one iframe to be attached to the page before searching.
  // Explicitly pass `timeoutMs` here (rather than relying on Playwright's
  // 30s default) since the preceding SSO/OAuth redirect chain can easily
  // take longer than 30s before the report iframe is attached to the DOM.
  try {
    await page.waitForSelector('iframe', {
      state: 'attached',
      timeout: timeoutMs,
    });
  } catch (error) {
    fs.mkdirSync(downloadsDir, { recursive: true });
    const screenshotPath = path.join(
      downloadsDir,
      `powerbi-iframe-not-found-${Date.now()}.png`,
    );
    try {
      await page.screenshot({ path: screenshotPath, fullPage: true });
    } catch {
      // Best-effort diagnostic only; ignore screenshot failures.
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `No <iframe> attached to the page within ${timeoutMs}ms (page url: ${page.url()}). ` +
        `The Power BI report embed likely never loaded (check SSO/auth redirect completed correctly). ` +
        `Diagnostic screenshot saved to: ${screenshotPath}. Original error: ${reason}`,
    );
  }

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

export function getCsvPath(baseName: string): string {
  fs.mkdirSync(downloadsDir, { recursive: true });
  return path.join(downloadsDir, `${baseName}.csv`);
}

export function toCsvField(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export async function extractVisualDataViaOcr(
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

export async function extractVisualDataViaDom(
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
    const rawText = await visual.innerText().catch(() => '');
    const cleanedText = rawText.replace(/\s+/g, ' ').trim();
    if (cleanedText.length > 0) {
      rows.push(`${index},${toCsvField(cleanedText)}`);
    }
  }

  fs.mkdirSync(downloadsDir, { recursive: true });
  fs.writeFileSync(destinationPath, rows.join('\n'), 'utf-8');
}
