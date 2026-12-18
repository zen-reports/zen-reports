export default {
  projectName: 'Zen Reports for Playwright',
  testRunName: 'Unit Tests Run #{N}',
  singleSummaryFile: true,
  testEnvironment: 'Staging',
  history: {
    mode: 'remote',
    serverUrl: 'http://localhost:3000',
    apiKey: process.env.ZEN_SERVER_API_KEY,
    fallbackToLocal: true,
    timeoutMs: 5000,
    projectId: 'playwright-reporter',
  },
};
