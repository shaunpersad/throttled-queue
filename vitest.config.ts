import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The memory tests call `gc()` to check that the queue releases settled executions.
    execArgv: ['--expose-gc'],
  },
});
