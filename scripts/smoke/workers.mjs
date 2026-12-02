import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';

/**
 * Runs the smoke checks in workerd, the runtime of Cloudflare Workers.
 */
const mf = new Miniflare({
  modules: true,
  scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
  modulesRoot: fileURLToPath(new URL('../..', import.meta.url)),
  modulesRules: [{ type: 'ESModule', include: ['**/*.js', '**/*.mjs'] }],
  compatibilityDate: '2025-01-01',
});

try {
  const response = await mf.dispatchFetch('http://localhost/');
  const { ok, passed, error } = await response.json();
  console.log(`workerd: ${ok ? `${passed.length} checks passed.` : error}`);
  process.exitCode = ok ? 0 : 1;
} finally {
  await mf.dispose();
}
