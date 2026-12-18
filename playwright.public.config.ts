import {defineConfig} from '@playwright/test';
import base from './playwright.config';
export default defineConfig({
  ...base,testDir:'./tests/public',metadata:{catalog:'public'},timeout:60000,
  use:{...base.use,baseURL:'http://127.0.0.1:3199',locale:'ko-KR'},
});
