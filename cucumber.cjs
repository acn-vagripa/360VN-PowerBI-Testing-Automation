const common = {
  paths: ["src/tests/features/**/*.feature"],
  import: ["src/tests/steps/**/*.ts", "src/tests/support/**/*.ts"],
  format: [
    "progress-bar",
    "html:reports/cucumber-report.html",
    "json:reports/cucumber-report.json",
  ],
  formatOptions: { snippetInterface: "async-await" },
};

module.exports = {
  default: common,
};

