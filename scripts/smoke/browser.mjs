import { chromium, firefox, webkit } from 'playwright';
import { serve } from './serve.mjs';

const server = await serve();
const url = `http://127.0.0.1:${server.address().port}/scripts/smoke/page.html`;
let failed = false;

for (const browserType of [chromium, firefox, webkit]) {
  const browser = await browserType.launch();
  try {
    const page = await browser.newPage();
    await page.goto(url);
    const result = await page.waitForFunction(() => window.smokeResult, null, { timeout: 15000 });
    const { ok, passed, error } = await result.jsonValue();
    console.log(`${browserType.name()} ${browser.version()}: ${ok ? `${passed.length} checks passed.` : error}`);
    failed ||= !ok;
  } finally {
    await browser.close();
  }
}

server.close();
process.exit(failed ? 1 : 0);
