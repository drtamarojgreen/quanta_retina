const { defineConfig } = require("cypress");

// Cypress specs and their run artifacts live under tests/cypress/.
module.exports = defineConfig({
  fixturesFolder: false,
  screenshotsFolder: "tests/cypress/screenshots",
  videosFolder: "tests/cypress/videos",
  downloadsFolder: "tests/cypress/downloads",
  e2e: {
    specPattern: "tests/cypress/e2e/**/*.cy.{js,jsx,ts,tsx}",
    supportFile: false,
  },
});
