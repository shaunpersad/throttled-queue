const lib = require('../../dist/index.cjs');

(async () => {
  const { runSmoke } = await import('./run.mjs');
  const { failIfProcessStaysAlive } = await import('./exitCheck.mjs');
  const passed = await runSmoke(lib);
  console.log(`CommonJS on Node.js ${process.version}: ${passed.length} checks passed.`);
  failIfProcessStaysAlive('CommonJS');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
