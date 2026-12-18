import {defineConfig} from 'vitest/config';
import {fileURLToPath} from 'node:url';
export default defineConfig({
  envDir:false,
  resolve:{alias:{'@':fileURLToPath(new URL('./src',import.meta.url))}},
  test:{environment:'node',env:{APP_MODE:'demo',EEON_CATALOG:'examples',AI_MODE:'off',APP_AI_BUDGET_USD:'0',APP_OPENROUTER_API_KEY:'',APP_PROMPT_LOGGING:'off'}},
});
