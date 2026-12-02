import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: { index: 'src/throttledQueue.ts' },
  format: ['esm', 'cjs'],
  /**
   * ES2020 runs in every supported runtime: Node.js 18, Chrome 98, Firefox 97, and Safari 15.4.
   */
  target: 'es2020',
  platform: 'neutral',
  dts: true,
  sourcemap: true,
  clean: true,
});
