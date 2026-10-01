const common = {
  paths: ['src/tests/features/**/growth-home.power-bi.feature'],
  import: ['src/tests/steps/**/*.ts', 'src/tests/support/**/*.ts'],
  format: [
    'progress-bar',
    'html:reports/cucumber-report.html',
    'json:reports/cucumber-report.json',
  ],
  formatOptions: { snippetInterface: 'async-await' },
  // Run scenarios (e.g. UAT and Prod Growth Engine dashboards) concurrently.
  // Each worker gets its own Playwright Browser/Context/Page via hooks.ts,
  // so there is no shared mutable state between parallel scenario runs.
  parallel: 2,
};

module.exports = {
  default: common,
};

