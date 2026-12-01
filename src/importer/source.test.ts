// @vitest-environment node
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SourceMeta } from './buildPack';
import { createSourceReader } from './source';

const meta: SourceMeta = { id: 'example', short: 'Закон', title: 'Пример', aliases: [], kind: 'law', category: 'fz', format: 'law', thread: 1, url: 'https://forum.russia.online/threads/example.1/', posted: '2026-12-01', lastEdited: '2026-12-01', snapshotAt: '2026-12-01' };
const text = 'Глава 1. Общее\nСтатья 1. Первая\n1. Норма.\nСтатья 2.1. Вторая\n1. Другая норма.\n1.1. Уточнение.\nСтатья 3. Третья\n1. Последняя норма.\n';
const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
const folder = () => { const path = mkdtempSync(join(tmpdir(), 'ro-source-test-')); folders.push(path); return path; };

describe('validated incremental source reader', () => {
  it('rejects a wrong format that silently loses law articles', () => {
    const result = createSourceReader().read(text, { ...meta, format: 'points' }, {});
    expect(result.issues.some(issue => /потерян|Не найдены/.test(issue.reason))).toBe(true);
  });
  it('reuses unchanged documents across runs and reparses changed text', () => {
    const cacheDir = folder();
    const first = createSourceReader({ cacheDir });
    const parsed = first.read(text, meta, {});
    expect(parsed.issues).toEqual([]);
    expect(first.stats).toEqual({ parsed: 1, reused: 0 });
    const second = createSourceReader({ cacheDir });
    expect(second.read(text, meta, {})).toEqual(parsed);
    expect(second.stats).toEqual({ parsed: 0, reused: 1 });
    expect(second.read(text.replace('Норма.', 'Изменённая норма.'), meta, {}).articles[0].parts[0].text).toBe('Изменённая норма.');
    expect(second.stats).toEqual({ parsed: 1, reused: 1 });
  });
  it('invalidates the cache for a format, parser or override change, not for the observation date', () => {
    const cacheDir = folder();
    const first = createSourceReader({ cacheDir, revision: 'one' });
    first.read(text, meta, {});
    first.read(text, { ...meta, snapshotAt: '2026-12-02' }, {});
    expect(first.stats).toEqual({ parsed: 1, reused: 1 });
    first.read(text, meta, { 'example-1': { reason: 'Correct title', title: 'Исправлено' } });
    expect(first.stats.parsed).toBe(2);
    const next = createSourceReader({ cacheDir, revision: 'two' });
    next.read(text, meta, {});
    expect(next.stats.parsed).toBe(1);
  });
  it('does not cache failed parses or trust a damaged cache file', () => {
    const cacheDir = folder();
    const first = createSourceReader({ cacheDir });
    first.read('Текст без статей', meta, {});
    first.read('Текст без статей', meta, {});
    expect(first.stats.parsed).toBe(2);
    const result = first.read(text, meta, {});
    expect(result.issues).toEqual([]);
    const cached = readdirSync(cacheDir).find(name => name.endsWith('.json'))!;
    writeFileSync(join(cacheDir, cached), '{"result":{"articles":[]},"digest":"damaged"}');
    const second = createSourceReader({ cacheDir });
    expect(second.read(text, meta, {}).articles).toHaveLength(3);
    expect(second.stats).toEqual({ parsed: 1, reused: 0 });
  });
});
