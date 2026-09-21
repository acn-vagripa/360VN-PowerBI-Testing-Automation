import { Then, When } from "@cucumber/cucumber";
import { expect } from "@playwright/test";
import type { CustomWorld } from "../support/world";
import { events } from "../support/events";

When(
  "I type {string} into the {string} field",
  async function (this: CustomWorld, value: string, id: string) {
    await events.typeByPlaceholder(this.page!, id, value);
  },
);

When(
  "I set the {string} range to {string}",
  async function (this: CustomWorld, id: string, value: string) {
    await events.setRangeById(this.page!, id, value);
  },
);

When(
  "I set the {string} color to {string}",
  async function (this: CustomWorld, id: string, value: string) {
    await events.setColorById(this.page!, id, value);
  },
);

When(
  "I select {string} from the {string} dropdown",
  async function (this: CustomWorld, value: string, id: string) {
    await events.selectOptionById(this.page!, id, value);
  },
);

When(
  "I check the {string} checkbox",
  async function (this: CustomWorld, id: string) {
    await events.checkById(this.page!, id);
  },
);

When(
  "I uncheck the {string} checkbox",
  async function (this: CustomWorld, id: string) {
    await events.uncheckById(this.page!, id);
  },
);

When(
  "I hover over the {string} button",
  async function (this: CustomWorld, id: string) {
    await events.hoverById(this.page!, id);
  },
);


Then(
  "the {string} field should have value {string}",
  async function (this: CustomWorld, id: string, expected: string) {
    const actual = await events.getValueById(this.page!, id);
    expect(actual).toBe(expected);
  },
);

Then(
  "the {string} checkbox should be checked",
  async function (this: CustomWorld, id: string) {
    const checked = await events.isCheckedById(this.page!, id);
    expect(checked).toBe(true);
  },
);

Then(
  "the {string} checkbox should not be checked",
  async function (this: CustomWorld, id: string) {
    const checked = await events.isCheckedById(this.page!, id);
    expect(checked).toBe(false);
  },
);

Then(
  "the form result should contain {string}",
  async function (this: CustomWorld, expected: string) {
    const text = await events.getTextById(this.page!, "form-result");
    expect(text).toContain(expected);
  },
);

