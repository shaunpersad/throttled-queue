import * as lib from '../../dist/index.js';
import { runSmoke } from './run.mjs';

export default {
  async fetch() {
    try {
      const passed = await runSmoke(lib);
      return Response.json({ ok: true, passed });
    } catch (err) {
      return Response.json({ ok: false, error: String(err) });
    }
  },
};
