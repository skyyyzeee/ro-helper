import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { auditSources, sourceHash } from './lib/forum-audit.mjs';

const origin = 'https://forum.russia.online';
const catalog = origin + '/forums/laws.1/';
const page = (thread, title = 'Уголовный кодекс') => '<h1>Законы</h1><div class="structItem-title"><a href="/threads/law.' + thread + '/">' + title + '</a></div>';
const thread = '<article class="message" data-content="post-10"><div class="message-attribution-main"><time datetime="2026-12-01T10:00:00+03:00"></time></div><div class="bbWrapper"><h2>Статья 1. Закон</h2><p>Действующая норма.</p><img src="https://other.invalid/image.png"><div class="bbCodeSpoiler-content"><p>Тоже норма.</p></div></div></article><article class="message" data-content="post-11"><div class="bbWrapper"><p>БЫЛО / СТАЛО: старая редакция.</p></div></article>';
const text = 'Статья 1. Закон\nДействующая норма.\nТоже норма.';
const makeJob = async () => ({ origin, runId: 'test', catalogs: [{ url: catalog }], sources: [{ server: 'arbatskiy', doc: 'uk', thread: 1, catalog, hash: await sourceHash(text) }] });
function setup(responses) {
  const dom = new JSDOM('<body>Не менять</body>', { url: origin });
  const calls = [];
  return { calls, document: dom.window.document, delay: async () => {}, fetch: async (url, options) => {
    calls.push({ url: String(url), headers: options?.headers });
    const r = responses[String(url)];
    assert(r, 'Unexpected request: ' + url);
    return { ok: (r.status ?? 200) === 200, status: r.status ?? 200, url: String(url), headers: new Headers(r.headers), text: async () => r.text ?? '' };
  } };
}
test('a readable archived thread is never current when absent from the current catalog', async () => {
  const env = setup({ [catalog]: { text: page(2) }, [origin + '/threads/1/']: { text: thread } });
  const result = await auditSources(await makeJob(), env);
  assert.equal(result.checks[0].status, 'not-listed');
  assert.equal(env.calls.length, 1, 'Do not waste a request on the archived thread');
  assert.equal(result.candidates[0].thread, 2);
  assert.equal(result.updates.length, 0);
});

test('binds a later normative message only by exact equality with the reviewed snapshot', async () => {
  const approval = '<article class="message" data-content="post-9"><div class="bbWrapper">Утверждено.</div></article>';
  const result = await auditSources(await makeJob(), setup({ [catalog]: { text: page(1) }, [origin + '/threads/1/']: { text: approval + thread } }));
  assert.equal(result.checks[0].status, 'unchanged');
  assert.deepEqual(result.checks[0].postIds, [10]);
});
test('reads only the selected normative post, includes spoilers and never mounts images', async () => {
  const env = setup({ [catalog]: { text: page(1) }, [origin + '/threads/1/']: { text: thread } });
  const result = await auditSources(await makeJob(), env);
  assert.equal(result.checks[0].status, 'unchanged');
  assert.deepEqual(result.checks[0].postIds, [10]);
  assert.equal(result.stats.postsRead, 1);
  assert.equal(env.document.body.innerHTML, 'Не менять');
  assert.equal(result.updates.length, 0);
});
test('304 responses reuse confirmed catalog and source evidence without parsing HTML', async () => {
  const job = await makeJob();
  const first = await auditSources(job, setup({ [catalog]: { text: page(1), headers: { etag: '"catalog"' } }, [origin + '/threads/1/']: { text: thread, headers: { etag: '"source"' } } }));
  const env = setup({ [catalog]: { status: 304 }, [origin + '/threads/1/']: { status: 304 } });
  const second = await auditSources({ ...job, cache: first.cache }, env);
  assert.equal(second.checks[0].status, 'unchanged');
  assert.equal(second.stats.parsedPages, 0);
  assert.equal(second.stats.notModified, 2);
  assert.equal(env.calls[1].headers['If-None-Match'], '"source"');
});
test('missing selected posts and unavailable catalogs are explicit incomplete results', async () => {
  const job = await makeJob();
  const missing = await auditSources({ ...job, sources: [{ ...job.sources[0], postIds: [99] }] }, setup({ [catalog]: { text: page(1) }, [origin + '/threads/1/']: { text: thread } }));
  assert.equal(missing.checks[0].status, 'selection-required');
  assert.equal(missing.complete, false);
  const blocked = await auditSources(job, setup({ [catalog]: { status: 503 } }));
  assert.equal(blocked.checks[0].status, 'catalog-unavailable');
  assert.equal(blocked.complete, false);
});
test('follows catalog pagination but never enters the canceled-project archive', async () => {
  const secondPage = catalog + 'page-2';
  const html = '<h1>Законы</h1><div class="block-container"><a href="' + secondPage + '">Дальше</a><div class="node-title"><a href="/forums/archive.2/">Отменённые законопроекты</a></div></div>';
  const result = await auditSources(await makeJob(), setup({ [catalog]: { text: html }, [secondPage]: { text: page(1) }, [origin + '/threads/1/']: { text: thread } }));
  assert.equal(result.checks[0].status, 'unchanged');
  assert.equal(result.stats.requests, 3);
});

test('does not invent numbered legal provisions from HTML list markers and preserves spoiler headings', async () => {
  const body = '<article class="message" data-content="post-10"><div class="bbWrapper"><h2>Статья 1. Закон</h2><ol><li>Первое условие.</li><li>Второе условие.</li></ol><div class="bbCodeSpoiler"><button class="bbCodeSpoiler-button">Спойлер: исключения</button><div class="bbCodeSpoiler-content">Важное исключение.</div></div></div></article>';
  const expected = 'Статья 1. Закон\nПервое условие.\nВторое условие.\nСПОЙЛЕР: ИСКЛЮЧЕНИЯ\nВажное исключение.\n';
  const job = await makeJob();
  job.sources[0].hash = await sourceHash(expected);
  const result = await auditSources(job, setup({ [catalog]: { text: page(1) }, [origin + '/threads/1/']: { text: body } }));
  assert.equal(result.checks[0].status, 'unchanged');
  assert.equal(result.updates.length, 0);
});

test('follows pagination of a nested current catalog, rather than only the root URL', async () => {
  const child = origin + '/forums/charters.2/';
  const job = await makeJob();
  job.catalogs[0].children = true;
  const result = await auditSources(job, setup({
    [catalog]: { text: '<h1>Законы</h1><div class="node-title"><a href="' + child + '">Уставы</a></div>' },
    [child]: { text: '<h1>Уставы</h1><div class="block-container"><a href="' + child + 'page-2">Дальше</a></div>' },
    [child + 'page-2']: { text: page(1) },
    [origin + '/threads/1/']: { text: thread },
  }));
  assert.equal(result.checks[0].status, 'unchanged');
  assert.equal(result.stats.requests, 4);
});
