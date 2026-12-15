import { After, AfterAll, Before, BeforeAll, setDefaultTimeout } from "@cucumber/cucumber";
import { chromium, type Browser } from "@playwright/test";
import type { CustomWorld } from './world';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
dotenv.config();

let browser: Browser;


const DEFAULT_STEP_TIMEOUT_MS = Number(process.env.STEP_TIMEOUT_MS) || 60_000;
setDefaultTimeout(DEFAULT_STEP_TIMEOUT_MS);

const tracesDir = path.resolve(process.cwd(), 'traces');

BeforeAll(async function () {
  const headless = process.env.HEADLESS !== "false";
  const devtools = process.env.DEVTOOLS === "true";
  const slowMo = Number(process.env.SLOW_MO_MS) || 0;
  browser = await chromium.launch({
    headless,
    slowMo,
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    args: devtools ? ["--auto-open-devtools-for-tabs"] : [],
  });
});


Before(async function (this: CustomWorld, { gherkinDocument }) {
  this.featureName = gherkinDocument.feature?.name;
  this.browser = browser;
  // acceptDownloads is explicit (rather than relying on the default) since the Power BI "Export data" step depends on downloads being captured.
  this.context = await browser.newContext({ acceptDownloads: true });
  // tsx/esbuild injects __name() into serialized evaluate callbacks; define it in the browser.
  await this.context.addInitScript(() => {
    (globalThis as any).__name = (target: unknown) => target;
  });
  this.page = await this.context.newPage();

  this.context.on("page", (newPage) => {
    this.page = newPage;
  });

  // Tracing is opt-in via TRACE=true, since it adds overhead and disk usage.
  if (process.env.TRACE === "true") {
    await this.context.tracing.start({
      screenshots: true,
      snapshots: true,
      sources: true,
    });
  }
});

After(async function (this: CustomWorld, { pickle }) {
  if (process.env.TRACE === "true" && this.context) {
    fs.mkdirSync(tracesDir, { recursive: true });
    const safeName = pickle.name.replace(/[^a-z0-9-_]+/gi, '-');
    const tracePath = path.join(tracesDir, `${safeName}-${Date.now()}.zip`);
    await this.context.tracing.stop({ path: tracePath });
    console.log(`Trace saved: ${tracePath} (view with: npx playwright show-trace "${tracePath}")`);
  }

  await this.page?.close();
  await this.context?.close();
});

AfterAll(async function () {
  await browser?.close();
});

