import { Then, When } from "@cucumber/cucumber";
import { expect } from "@playwright/test";
import type { CustomWorld } from "../support/world";
import { events } from "../support/events";

When(
  "I click the {string} button",
  async function (this: CustomWorld, id: string) {
    await events.clickById(this.page!, id);
  },
);

When(
  "I click the {string} button {int} times",
  async function (this: CustomWorld, id: string, times: number) {
    for (let i = 0; i < times; i++) {
      await events.clickById(this.page!, id);
    }
  },
);

Then(
  "the counter value should be {string}",
  async function (this: CustomWorld, expected: string) {
    const actual = await events.getTextById(this.page!, "counter-value");
    expect(actual.trim()).toBe(expected);
  },
);

