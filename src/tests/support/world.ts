import { setWorldConstructor, World, IWorldOptions } from "@cucumber/cucumber";
import type { Browser, BrowserContext, Frame, Page } from '@playwright/test';

export class CustomWorld extends World {
  browser?: Browser;
  context?: BrowserContext;
  page?: Page;
  frame?: Frame; 
  // Set by the "I open the Growth Engine URL for ..." step so downstream
  // extraction steps can namespace output files per environment (e.g. to
  // avoid CSV filename collisions when UAT/Prod scenarios run in parallel).
  growthEngineEnvironment?: 'uat' | 'prod';

  constructor(options: IWorldOptions) {
    super(options);
  }
}

setWorldConstructor(CustomWorld);

