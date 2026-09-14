import { Given, Then } from "@cucumber/cucumber";
import { expect } from "@playwright/test";
import type { CustomWorld } from "../support/world";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5173";

Given("I open the home page", async function (this: CustomWorld) {
  await this.page!.goto(BASE_URL);
});

Then(
  "the page title should contain {string}",
  async function (this: CustomWorld, expected: string) {
    await expect(this.page!).toHaveTitle(new RegExp(expected));
  },
);

