import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJob, validateResult, applyResult } from './lib/forum-job.mjs';
import { sourceHash } from './lib/forum-audit.mjs';
async function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'ro-forum-job-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ['tverskoi', 'arbatskiy', 'kutuzovskiy', 'presnenskiy', '_shared']) mkdirSync(join(root, 'data', name, 'sources'), { recursive: true });
  const dir = join(root, 'data', 'tverskoi', 'sources');
  const meta = { id: 'uk', thread: 1, catalog: 'https://forum.russia.online/forums/laws.1/', format: 'law', lastEdited: '2026-10-01T10:00:00+03:00', snapshotAt: '2026-10-01' };
  writeFileSync(join(dir, 'uk.meta.json'), JSON.stringify(meta));
  writeFileSync(join(dir, 'uk.txt'), 'Старая норма');
  const job = await createJob(root);
  const check = { key: 'tverskoi/uk', server: 'tverskoi', doc: 'uk', thread: 1, status: 'changed', hash: await sourceHash('Статья 1. Закон\n1. Новая норма.'), postIds: [10], edited: null };
  const result = { kind: 'laws-audit', schema: 2, runId: job.runId, checkedAt: '2026-12-01T10:00:00Z', checks: [check], updates: [{ ...check, text: 'Статья 1. Закон\n1. Новая норма.' }], candidates: [], catalogIssues: [] };
  return { root, dir, job, result, meta };
}
test('rejects stale jobs, unknown source keys and corrupt text before writing any file', async t => {
  const { root, dir, job, result } = await fixture(t);
  for (const corrupt of [
    { ...result, runId: 'old-job' },
    { ...result, checks: [{ ...result.checks[0], doc: '../uk' }] },
    { ...result, updates: [{ ...result.updates[0], text: 'Подменённый текст' }] },
    { ...result, checks: [] },
  ]) await assert.rejects(applyResult(root, job, corrupt, ['tverskoi/uk']));
  assert.equal(readFileSync(join(dir, 'uk.txt'), 'utf8'), 'Старая норма');
});
test('review does not edit sources; explicit application binds posts without inventing edit dates', async t => {
  const { root, dir, job, result, meta } = await fixture(t);
  assert.equal((await validateResult(job, result)).complete, true);
  assert.equal(readFileSync(join(dir, 'uk.txt'), 'utf8'), 'Старая норма');
  await applyResult(root, job, result, ['tverskoi/uk']);
  const saved = JSON.parse(readFileSync(join(dir, 'uk.meta.json')));
  assert.equal(saved.lastEdited, meta.lastEdited);
  assert.equal(saved.editDateKnown, false);
  assert.equal(saved.checkedAt, result.checkedAt);
  assert.deepEqual(saved.postIds, [10]);
  assert.equal(readFileSync(join(dir, 'uk.txt'), 'utf8'), 'Статья 1. Закон\n1. Новая норма.');
});
test('refuses to overwrite a snapshot changed locally while the browser was reading', async t => {
  const { root, dir, job, result } = await fixture(t);
  writeFileSync(join(dir, 'uk.txt'), 'Локальная правка');
  await assert.rejects(applyResult(root, job, result, ['tverskoi/uk']), /исходник изменился/);
  assert.equal(readFileSync(join(dir, 'uk.txt'), 'utf8'), 'Локальная правка');
});

test('watched reference topics cannot be applied as normative source files', async t => {
  const { root, result } = await fixture(t);
  const watch = { server: 'tverskoi', doc: 'watch-2', thread: 2, catalog: 'https://forum.russia.online/forums/laws.1/', hash: await sourceHash('Справочная тема'), postIds: [20], reason: 'Описание эмблемы' };
  writeFileSync(join(root, 'data', 'forum-watch.json'), JSON.stringify([watch]));
  const job = await createJob(root);
  result.runId = job.runId;
  result.checks.push({ ...watch, key: 'tverskoi/watch-2', status: 'unchanged', watchOnly: true });
  await assert.rejects(applyResult(root, job, result, ['tverskoi/watch-2']), /не заменяет нормативный исходник/);
});

test('rejects a title-only message before replacing the normative snapshot', async t => {
  const { root, dir, job, result } = await fixture(t);
  result.updates[0].text = 'Регламент подачи обращений.';
  result.updates[0].hash = result.checks[0].hash = await sourceHash(result.updates[0].text);
  await assert.rejects(applyResult(root, job, result, ['tverskoi/uk']), /не прошла разбор/);
  assert.equal(readFileSync(join(dir, 'uk.txt'), 'utf8'), 'Старая норма');
});
