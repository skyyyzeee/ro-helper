import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { browserCode } from './lib/forum-job.mjs';
import { sourceHash, AUDIT_REVISION } from './lib/forum-audit.mjs';

test('the actual bookmark survives empty window.name and refuses duplicate runs', async () => {
  const dom = new JSDOM('<body></body>', { url: 'https://forum.russia.online/', runScripts: 'outside-only' });
  const win = dom.window;
  Object.defineProperty(win.crypto, 'subtle', { value: webcrypto.subtle });
  Object.assign(win, { TextEncoder, AbortSignal, Blob });
  const text = 'Статья 1. Закон\nДействующая норма.\n';
  const catalog = 'https://forum.russia.online/forums/laws.1/';
  const job = { kind: 'laws-audit-job', collectorRevision: AUDIT_REVISION, runId: 'test', catalogs: [{ url: catalog }], sources: [{ server: 'tverskoi', doc: 'uk', thread: 1, catalog, postIds: [10], hash: await sourceHash('Старая норма') }] };
  let downloads = [], calls = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  win.alert = message => { throw new Error(message); };
  win.fetch = async url => {
    calls++;
    await gate;
    return { ok: true, status: 200, url: String(url), headers: new Headers(), text: async () => String(url) === catalog
      ? '<h1>Законы</h1><div class="structItem-title"><a href="/threads/law.1/">Уголовный кодекс</a></div>'
      : '<article class="message" data-content="post-10"><div class="bbWrapper"><h2>Статья 1. Закон</h2><p>Действующая норма.</p></div></article>' };
  };
  win.URL.createObjectURL = blob => { downloads.push(blob); return 'blob:result'; };
  win.URL.revokeObjectURL = () => {};
  win.HTMLAnchorElement.prototype.click = () => {};
  win.setTimeout = fn => { fn(); return 0; };
  win.history.replaceState(null, '', '/#ro-helper-audit=' + encodeURIComponent(JSON.stringify(job)));
  const code = browserCode();
  const launch = win.location.href;
  let warning;
  win.alert = message => { warning = message; };
  await win.eval(code.replace(AUDIT_REVISION, 'older-version'));
  assert.ok(warning.includes('older-version') && warning.includes(AUDIT_REVISION));
  assert.equal(win.location.href, launch);
  assert.equal(calls, 0);
  assert.equal(win.document.getElementById('ro-helper-laws-audit'), null);
  const first = win.eval(code);
  await win.eval(code);
  assert.equal(calls, 1);
  release();
  await first;
  assert.equal(calls, 2);
  assert.equal(downloads.length, 1);
  const result = JSON.parse(await downloads[0].text());
  assert.equal(result.updates[0].text, text);
  assert.deepEqual(result.checks[0].postIds, [10]);
  assert.equal(win.name, '');
  assert.equal(win.location.href, 'https://forum.russia.online/');
  assert.match(win.document.body.textContent, /Изменилось: 1/);
  dom.window.close();
});
