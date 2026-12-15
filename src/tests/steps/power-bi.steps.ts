import { Given, Then, type DataTable } from '@cucumber/cucumber';
import fs from 'fs';
import path from 'path';
import type { CustomWorld } from '../support/world';
import {
  extractVisualDataViaDom,
  extractVisualDataViaOcr,
  getCsvPath,
  locatePbiActionElement,
  waitForDashboardReportReady,
  uatUrl,
  prodUrl,
  downloadsDir,
  featureOutputName,
  username,
  password,
  drillDownAllTableRows,
  openSlicerDropdown,
  toggleSlicerItemExpand,
  collapseSlicerItem,
  selectSlicerItem
} from '../support/utility.ts';
import { extractPowerBiMatrixToJson } from '../functions/extract-table-to-json.ts';
import { extractPowerBiKpiToJson } from '../functions/extract-kpi-to-json.ts';
import { ocrReport, similarity } from '../functions/ocr-card-titles.ts';
import { expect } from '@playwright/test';
import { events } from '../support/events.ts';

const growthEngineUrls: Record<'uat' | 'prod', string> = {
  uat: uatUrl,
  prod: prodUrl
};

Given(
  'I open the Growth Engine URL for {string}',
  async function (this: CustomWorld, environment: string) {
    const key = environment.trim().toLowerCase() as 'uat' | 'prod';
    const url = growthEngineUrls[key];
    if (!url) {
      throw new Error(`Unknown Growth Engine environment: "${environment}"`);
    }
    this.growthEngineEnvironment = key;
    await this.page!.goto(url);
  }
);

Given(
  'I execute authentication for Growth Engine {string}',
  async function (this: CustomWorld, environment: string) {
    const key = environment.trim().toLowerCase() as 'uat' | 'prod';
    const url = growthEngineUrls[key];
    if (!url) {
      throw new Error(`Unknown Growth Engine environment: "${environment}"`);
    }
    this.growthEngineEnvironment = key;
    await this.page!.goto(url);

    const isClosedError = (error: unknown) =>
      error instanceof Error && /has been closed/i.test(error.message);
    try {
      await this.page!.waitForLoadState('load');

      const lightboxAppeared = await this.page!.waitForSelector(
        "[id='lightbox']",
        {
          state: 'visible',
          timeout: 60 * 1000
        }
      )
        .then(() => true)
        .catch(() => false);

      if (lightboxAppeared) {
        // Page Title should contain
        await expect(this.page!).toHaveTitle(
          new RegExp('Sign in to your account')
        );
        // I type username
        await events.typeByPlaceholder(
          this.page!,
          'Email, phone, or Skype',
          username
        );
        // I click Next button
        await events.clickById(this.page!, 'idSIButton9');
        // Then I type password
        await events.typeByPlaceholder(this.page!, 'Password', password);
        console.log(`Here 1 Passw ===>`, password);
        // I click Sign in button
        await events.clickById(this.page!, 'idSIButton9');
      } else {
        console.log(
          'Login lightbox did not appear within the timeout; assuming an ' +
            'already-authenticated session (cached SSO) and continuing without signing in.'
        );
      }
    } catch (error) {
      if (isClosedError(error)) {
        const openPages =
          this.context?.pages().filter((p) => !p.isClosed()) ?? [];
        const recoveredPage = openPages.at(-1);

        if (recoveredPage) {
          console.warn(
            'Original page was closed; recovered by switching to the newest open page in the context.'
          );
          this.page = recoveredPage;
          try {
            await this.page.waitForLoadState('load');
            return;
          } catch (retryError) {
            const reason =
              retryError instanceof Error
                ? retryError.message
                : String(retryError);
            throw new Error(
              `Page failed to finish loading after recovering from a closed page: ${reason}`
            );
          }
        }
      }

      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Page failed to finish loading: ${reason}`);
    }
  }
);

Then(
  'I click date filter button {string}',
  async function (this: CustomWorld, button: string) {
    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    const locateBtn = frame
      .getByTitle(button, { exact: true })
      .locator('xpath=ancestor::*[@role="button"][1]');

    const matchCount = await locateBtn.count();
    console.log(
      `[date filter button "${button}"] matched elements: ${matchCount}`
    );
    if (matchCount > 0) {
      const outerHtml = await locateBtn.first().evaluate((el) => el.outerHTML);
      console.log(
        `[date filter button "${button}"] first match outerHTML: ${outerHtml}`
      );
    }

    await locateBtn.click();
  }
);

Then(
  'I click the PowerBI element with name {string}',
  async function (this: CustomWorld, label: string) {
    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    const qtdButton = await locatePbiActionElement(frame, label);

    if (process.env.HIGHLIGHT_CLICKS === 'true') {
      await qtdButton.highlight();
      await this.page!.waitForTimeout(1000);
    }

    await qtdButton.click();
  }
);

// Generated by GitHub Copilot - Dec-02-2026
Then(
  'I click drill down button of table with label {string}',
  async function (this: CustomWorld, label: string) {
    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    await drillDownAllTableRows(frame, label);
  }
);

// Generated by GitHub Copilot - Dec-09-2026
Then(
  'I extract the Power BI matrix data to JSON',
  async function (this: CustomWorld) {
    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    const { filePath, model } = await extractPowerBiMatrixToJson(frame, {
      outputName: featureOutputName(this.featureName)
    });
    console.log(
      `Extracted ${model.metadata.collectedRowCount} matrix rows to JSON: ${filePath}`
    );
  }
);

Then(
  'I extract the Power BI KPI data to JSON',
  async function (this: CustomWorld) {
    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    const { filePath, model } = await extractPowerBiKpiToJson(frame);
    console.log(
      `Extracted ${model.content.length} KPI cards to JSON: ${filePath}`
    );
  }
);

// The feature lists only the expected card titles. OCR reads the screen, each declared title is matched to the card it
// belongs to (and must match closely, or the test fails), then OCR also supplies subtitles, reference labels and table
// titles before the KPI data is extracted.
// TODO: Even the title is not declared in the feature, OCR will attempt to match it to the correct card.
Then('I extract the Power BI KPI data to JSON with card titles',
  async function (this: CustomWorld, table: DataTable) {
    const declaredTitles = table.hashes().map((row) => row['Card title']);

    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    const ocr = await ocrReport(this.page!, frame);

    const cardTitles: Record<string, string> = {};
    const cardSubtitles: Record<string, string> = {};
    const referenceLabels: Record<string, string[]> = {};
    const failures: string[] = [];
    const used = new Set<(typeof ocr.cards)[number]>();

    for (const expected of declaredTitles) {
      let best: (typeof ocr.cards)[number] | undefined;
      let bestScore = 0;
      for (const card of ocr.cards) {
        if (used.has(card)) continue;
        const score = similarity(card.title, expected);
        if (score > bestScore) {
          best = card;
          bestScore = score;
        }
      }
      console.log(
        `Card title "${expected}": OCR "${best?.title ?? '(none)'}" (${bestScore.toFixed(2)})` +
          (best?.subtitle ? ` | subtitle: "${best.subtitle}"` : '')
      );
      if (!best || bestScore < 0.8) {
        failures.push(
          `"${expected}" was not found on screen (closest OCR: "${best?.title ?? ''}")`
        );
        continue;
      }
      used.add(best);
      cardTitles[best.firstLabel] = expected;
      if (best.subtitle) cardSubtitles[best.firstLabel] = best.subtitle;
      if (best.referenceLabels.some(Boolean)) {
        referenceLabels[best.firstLabel] = best.referenceLabels;
      }
    }
    if (failures.length > 0) {
      throw new Error(`Card title mismatch:\n${failures.join('\n')}`);
    }

    const tableTitles = Object.fromEntries(
      ocr.tables
        .filter((t) => t.title)
        .map((t) => [t.firstHeader, t.title])
    );
    console.log(`OCR table titles: ${JSON.stringify(tableTitles)}`);

    const { filePath, model } = await extractPowerBiKpiToJson(frame, {
      cardTitles,
      cardSubtitles,
      referenceLabels,
      tableTitles,
      outputName: featureOutputName(this.featureName)
    });
    console.log(
      `Extracted ${model.content.length} KPI items to JSON: ${filePath}`
    );
  }
);

Then(
  'I wait for the dashboard report to finish loading',
  async function (this: CustomWorld) {
    this.frame = await waitForDashboardReportReady(this.page!);
  }
);

Then(
  'I extract dashboard data via OCR to CSV',
  async function (this: CustomWorld) {
    const frame = await waitForDashboardReportReady(this.page!);
    const filePath = path.join(downloadsDir, 'powerbi-ocr-export.csv');
    fs.mkdirSync(downloadsDir, { recursive: true });

    await extractVisualDataViaOcr(frame, this.page!, filePath);
    console.log(`OCR-extracted CSV saved to: ${filePath}`);
  }
);

Then(
  'I extract dashboard data via DOM to CSV',
  async function (this: CustomWorld) {
    const frame = await waitForDashboardReportReady(this.page!);
    // Namespace the output file by environment (uat/prod) when known. The path always resolves to the same file name for a given environment, so each run intentionally replaces the previous export instead of accumulating suffixed files.
    const baseName = this.growthEngineEnvironment
      ? `powerbi-dom-export-${this.growthEngineEnvironment}`
      : 'powerbi-dom-export';
    const filePath = getCsvPath(baseName);

    await extractVisualDataViaDom(frame, this.page!, filePath);
    console.log(`DOM-extracted CSV saved to: ${filePath}`);
  }
);

// Generated by GitHub Copilot - Oct-03-2026
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';

Given(
  'I open the PowerBI client embed demo page',
  async function (this: CustomWorld) {
    await this.page!.goto(`${BASE_URL}/powerbi-demo.html`);
  }
);

Then(
  'I click the PowerBI demo {string} button',
  async function (this: CustomWorld, button: string) {
    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    const qtdButton = await locatePbiActionElement(frame, button);
    await qtdButton.click();
  }
);

Then(
  'the PowerBI status message should mention {string}',
  async function (this: CustomWorld, expectedText: string) {
    const status = this.page!.locator('#powerbi-status');
    await expect(status).toContainText(expectedText);
  }
);

Then(
  'I open the dropdown filter {string}',
  async function (this: CustomWorld, label: string) {
    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    await openSlicerDropdown(frame, label);
  }
);

Then(
  'I expand the dropdown item {string}',
  async function (this: CustomWorld, item: string) {
    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    await toggleSlicerItemExpand(frame, item);
  }
);

Then(
  'I collapse the dropdown item {string}',
  async function (this: CustomWorld, item: string) {
    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    await collapseSlicerItem(frame, item);
  }
);

Then(
  'I select the dropdown item {string}',
  async function (this: CustomWorld, item: string) {
    const frame = this.frame ?? (await waitForDashboardReportReady(this.page!));
    await selectSlicerItem(frame, item);
  }
);
