import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { sourceHash, AUDIT_REVISION } from './forum-audit.mjs';
import { createSourceReader } from '../../src/importer/source.ts';

const folders = ['tverskoi', 'arbatskiy', 'kutuzovskiy', 'presnenskiy', '_shared'];
const origin = 'https://forum.russia.online';
const statuses = new Set(['unchanged', 'changed', 'not-listed', 'catalog-unavailable', 'selection-required', 'unavailable']);
const keyOf = row => row.server + '/' + row.doc;
const requireThat = (condition, message) => { if (!condition) throw new Error(message); };

export function browserCode(job = null) {
  const module = readFileSync(new URL('./forum-audit.mjs', import.meta.url), 'utf8').replace(/^export /gm, '');
  return readFileSync(new URL('../laws-check-page.js', import.meta.url), 'utf8')
    .replace('/* FORUM_AUDIT_MODULE */', module)
    .replace('/* LAWS_CHECK_JOB */ null', JSON.stringify(job));
}

/** Metadata is the single source registry. An expected catalog is not proof of membership. */
export async function createJob(root, cache) {
  const sources = [];
  const reader = createSourceReader({ cacheDir: join(root, '.cache', 'forum-import') });
  for (const server of folders) {
    const dir = join(root, 'data', server, 'sources');
    for (const file of readdirSync(dir).filter(name => name.endsWith('.meta.json')).sort()) {
      const meta = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      requireThat(/^[a-z0-9-]+$/.test(meta.id) && file === meta.id + '.meta.json', 'Неверный id исходника: ' + file);
      requireThat(Number.isSafeInteger(meta.thread) && meta.thread > 0, 'Нет номера темы: ' + file);
      const catalog = new URL(meta.catalog);
      requireThat(catalog.origin === origin && /^\/forums\//.test(catalog.pathname), 'Нет действующего раздела для ' + server + '/' + meta.id);
      const text = readFileSync(join(dir, meta.id + '.txt'), 'utf8');
      const hash = await sourceHash(text);
      let overrides = {};
      try { overrides = JSON.parse(readFileSync(join(root, 'data', server, 'overrides.json'), 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      const baselineValid = !reader.read(text, meta, overrides).issues.length;
      sources.push({ server, doc: meta.id, title: meta.title, thread: meta.thread, catalog: catalog.href, hash,
        ...(baselineValid ? {} : { baselineValid: false }),
        ...(meta.postIds ? { postIds: meta.postIds } : meta.postIndexes ? { postIndexes: meta.postIndexes } : {}) });
    }
  }
  try {
    const watched = JSON.parse(readFileSync(join(root, 'data', 'forum-watch.json'), 'utf8'));
    for (const source of watched) {
      requireThat(folders.includes(source.server) && /^watch-\d+$/.test(source.doc) && /^[a-f0-9]{64}$/.test(source.hash), 'Неверная запись наблюдения за темой');
      sources.push({ ...source, watchOnly: true });
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const usableCache = cache?.revision === AUDIT_REVISION ? {
    revision: AUDIT_REVISION,
    catalogs: Object.fromEntries(Object.entries(cache.catalogs ?? {}).filter(([, entry]) => entry.etag)),
    sources: Object.fromEntries(Object.entries(cache.sources ?? {}).filter(([, entry]) => entry.etag)),
  } : null;
  return { kind: 'laws-audit-job', collectorRevision: AUDIT_REVISION, origin, runId: randomUUID(), catalogs: [...new Set(sources.map(row => row.catalog))].map(url => ({ url })), sources,
    ...(usableCache && (Object.keys(usableCache.catalogs).length || Object.keys(usableCache.sources).length) ? { cache: usableCache } : {}) };
}

/** Validate the entire receipt before any snapshot can be written. Unknown files and partial receipts are refused. */
export async function validateResult(job, result) {
  requireThat(result?.kind === 'laws-audit' && result.schema === 2 && result.runId === job.runId, 'Результат относится к другому запуску. Обновите закладку и повторите проверку.');
  requireThat(Number.isFinite(Date.parse(result.checkedAt)), 'Нет времени сверки');
  requireThat(Array.isArray(result.checks) && result.checks.length === job.sources.length && Array.isArray(result.updates) && Array.isArray(result.candidates) && Array.isArray(result.catalogIssues), 'Неполный результат проверки');
  const registered = new Map(job.sources.map(row => [keyOf(row), row]));
  const seen = new Set();
  for (const row of result.checks) {
    const source = registered.get(keyOf(row));
    requireThat(source && !seen.has(keyOf(row)) && row.key === keyOf(row) && row.thread === source.thread && statuses.has(row.status) && !!row.watchOnly === !!source.watchOnly, 'Неизвестный или повторный источник');
    seen.add(keyOf(row));
    if (['unchanged', 'changed'].includes(row.status)) {
      requireThat(/^[a-f0-9]{64}$/.test(row.hash) && row.postIds?.length > 0 && row.postIds.every(id => Number.isSafeInteger(id) && id > 0) && new Set(row.postIds).size === row.postIds.length, 'Нет точных сообщений или контрольной суммы');
      requireThat(!source.postIds || JSON.stringify(source.postIds) === JSON.stringify(row.postIds), 'Изменился выбор нормативных сообщений');
      requireThat(row.status !== 'unchanged' || row.hash === source.hash, 'Несовпадающий снимок объявлен неизменённым');
      for (const date of [row.posted, row.edited]) requireThat(!date || Number.isFinite(Date.parse(date)), 'Некорректная дата форума');
    }
  }
  const changed = result.checks.filter(row => row.status === 'changed');
  requireThat(result.updates.length === changed.length, 'Число новых текстов не совпало');
  const updates = new Map();
  for (const update of result.updates) {
    const check = changed.find(row => row.key === keyOf(update));
    requireThat(check && !updates.has(check.key) && typeof update.text === 'string' && update.text.trim() && update.hash === check.hash && await sourceHash(update.text) === check.hash, 'Повреждён или подменён текст изменения');
    updates.set(check.key, update);
  }
  return { checks: result.checks, updates, complete: !result.catalogIssues.length && result.checks.every(row => ['unchanged', 'changed'].includes(row.status)) };
}

/** Explicit selections only; all baselines and files are prepared before the first replacement. */
export async function applyResult(root, job, result, keys) {
  const validated = await validateResult(job, result);
  requireThat(Array.isArray(keys) && new Set(keys).size === keys.length, 'Неверный список документов');
  const writes = [];
  const reader = createSourceReader({ cacheDir: join(root, '.cache', 'forum-import') });
  for (const key of keys) {
    const row = validated.checks.find(check => check.key === key);
    requireThat(row && ['changed', 'unchanged'].includes(row.status), 'Источник не подтверждён: ' + key);
    const source = job.sources.find(item => keyOf(item) === key);
    requireThat(!source.watchOnly, 'Справочная или дублирующая тема не заменяет нормативный исходник: ' + key);
    const dir = join(root, 'data', source.server, 'sources');
    const metaPath = join(dir, source.doc + '.meta.json'), textPath = join(dir, source.doc + '.txt');
    const metaBefore = readFileSync(metaPath, 'utf8'), textBefore = readFileSync(textPath, 'utf8');
    const meta = JSON.parse(metaBefore);
    requireThat(meta.thread === source.thread && meta.catalog === source.catalog && await sourceHash(textBefore) === source.hash, 'Локальный исходник изменился после начала сверки: ' + key);
    meta.postIds = row.postIds;
    delete meta.postIndexes;
    delete meta.availability;
    meta.snapshotAt = result.checkedAt.slice(0, 10);
    meta.checkedAt = result.checkedAt;
    if (row.edited) { meta.lastEdited = new Date(Date.parse(row.edited) + 3 * 3600000).toISOString().slice(0, 19) + '+03:00'; delete meta.editDateKnown; }
    else if (row.status === 'changed') meta.editDateKnown = false;
    {
      const text = row.status === 'changed' ? validated.updates.get(key).text : textBefore;
      let overrides = {};
      try { overrides = JSON.parse(readFileSync(join(root, 'data', source.server, 'overrides.json'), 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      const parsed = reader.read(text, meta, overrides);
      requireThat(!parsed.issues.length, key + ': новая редакция не прошла разбор — ' + parsed.issues.map(issue => issue.reason).join('; '));
      if (row.status === 'changed') writes.push({ path: textPath, before: textBefore, after: text });
    }
    writes.push({ path: metaPath, before: metaBefore, after: JSON.stringify(meta, null, 2) + '\n' });
  }
  const completed = [];
  try {
    for (const write of writes) {
      writeFileSync(write.path + '.audit-tmp', write.after);
      renameSync(write.path + '.audit-tmp', write.path);
      completed.push(write);
    }
  } catch (error) {
    for (const write of completed.reverse()) writeFileSync(write.path, write.before);
    throw error;
  } finally {
    for (const write of writes) { try { unlinkSync(write.path + '.audit-tmp'); } catch { /* No pending temporary file. */ } }
  }
  return keys.length;
}
