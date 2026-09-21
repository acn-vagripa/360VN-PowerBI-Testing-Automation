import { Given, Then } from "@cucumber/cucumber";
import { expect } from "@playwright/test";
import type { CustomWorld } from "../support/world";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5173";

Given("I open the home page", async function (this: CustomWorld) {
  await this.page!.goto(BASE_URL);
});


