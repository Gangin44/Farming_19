import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'./tests/e2e',retries:0,workers:1,reporter:'list',
  globalSetup:'./tests/start-demo.ts',
  use:{baseURL:'http://127.0.0.1:3198',launchOptions:{executablePath:process.env.E2E_CHROMIUM_PATH||undefined}},
});
