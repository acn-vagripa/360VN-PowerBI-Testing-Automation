import { Given } from "@cucumber/cucumber";
import type { CustomWorld } from "../support/world";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5173";

Given("I open the home page", async function (this: CustomWorld) {
  await this.page!.goto(BASE_URL);
});


