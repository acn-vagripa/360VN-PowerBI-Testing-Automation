import type { Page } from "@playwright/test";

/**
 * Reusable, low-level browser interaction methods.
 * Keep step definitions thin by delegating actions here.
 */
export const events = {
  async goto(page: Page, url: string) {
    await page.goto(url);
  },

  async clickById(page: Page, id: string) {
    await page.locator(`#${id}`).click();
  },

  async clickByRole(page: Page, name: string) {
    await page.getByRole("button", { name }).click();
  },

  async hoverById(page: Page, id: string) {
    await page.locator(`#${id}`).hover();
  },

  async scrollDown(page: Page, pixels = 500) {
    await page.mouse.wheel(0, pixels);
  },

  async scrollToElement(page: Page, id: string) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
  },

  async typeByLabel(page: Page, label: string, value: string) {
    await page.getByLabel(label).fill(value);
  },

  async typeByPlaceholder(page: Page, placeholder: string, value: string) {
    await page.getByPlaceholder(placeholder).fill(value);
  },

  async typeById(page: Page, id: string, value: string) {
    await page.locator(`#${id}`).fill(value);
  },

  async selectOptionById(page: Page, id: string, value: string) {
    await page.locator(`#${id}`).selectOption(value);
  },

  async checkById(page: Page, id: string) {
    await page.locator(`#${id}`).check();
  },

  async uncheckById(page: Page, id: string) {
    await page.locator(`#${id}`).uncheck();
  },

  async setRangeById(page: Page, id: string, value: string) {
    await page.locator(`#${id}`).fill(value);
  },

  async setColorById(page: Page, id: string, value: string) {
    await page.locator(`#${id}`).fill(value);
  },

  async uploadFileById(page: Page, id: string, filePath: string) {
    await page.locator(`#${id}`).setInputFiles(filePath);
  },

  async focusById(page: Page, id: string) {
    await page.locator(`#${id}`).focus();
  },

  async isCheckedById(page: Page, id: string) {
    return page.locator(`#${id}`).isChecked();
  },

  async getValueById(page: Page, id: string) {
    return page.locator(`#${id}`).inputValue();
  },

  async getTextById(page: Page, id: string) {
    return page.locator(`#${id}`).innerText();
  },

  async waitForPageLoad(page: Page, state: "load" | "domcontentloaded" | "networkidle" = "load") {
      await page.waitForLoadState(state);
  },
};

