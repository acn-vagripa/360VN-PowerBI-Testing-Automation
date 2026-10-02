import { After, AfterAll, Before, BeforeAll, setDefaultTimeout } from "@cucumber/cucumber";
import { chromium, type Browser } from "@playwright/test";
import type { CustomWorld } from './world';
import dotenv from 'dotenv';
dotenv.config();

let browser: Browser;


const DEFAULT_STEP_TIMEOUT_MS = Number(process.env.STEP_TIMEOUT_MS) || 60_000;
setDefaultTimeout(DEFAULT_STEP_TIMEOUT_MS);
console.log(`Here 1 TImeout ===>`, { DEFAULT_STEP_TIMEOUT_MS, });

BeforeAll(async function () {
  const headless = process.env.HEADLESS !== "false";
  const devtools = process.env.DEVTOOLS === "true";
  browser = await chromium.launch({
    headless,
    args: devtools ? ["--auto-open-devtools-for-tabs"] : [],
  });
});


Before(async function (this: CustomWorld) {
  this.browser = browser;
  // acceptDownloads is explicit (rather than relying on the default) since
  // the Power BI "Export data" step depends on downloads being captured.
  this.context = await browser.newContext({ acceptDownloads: true });
  this.page = await this.context.newPage();

  this.context.on("page", (newPage) => {
    this.page = newPage;
  });
});

After(async function (this: CustomWorld) {
  await this.page?.close();
  await this.context?.close();
});

AfterAll(async function () {
  await browser?.close();
});

