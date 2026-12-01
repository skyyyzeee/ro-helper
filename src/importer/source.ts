import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SourceMeta } from './buildPack';
import { cleanLines, parseLawText, type ParsedLaw } from './lawText';
import { applyOverrides, type Overrides } from './overrides';

const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const revisionFiles = ['source.ts', 'lawText.ts', 'points.ts', 'sections.ts', 'sanctions.ts', 'overrides.ts', '../core/model.ts'];
let currentRevision: string | undefined;
const parserRevision = () => currentRevision ??= digest(revisionFiles.map(path => readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n'));

/** Refuse an apparently successful parse which discarded the document's explicit article headings. */
function validateCoverage(text: string, parsed: ParsedLaw): void {
  if (!parsed.articles.length) {
    parsed.issues.push({ line: '', reason: 'Не найдены статьи или пункты: импорт пустого документа запрещён' });
    return;
  }
  const expected = new Set(cleanLines(text).flatMap(line => {
    const heading = /^Статья\s+(\d+(?:\.\d+)*)(?:\s*\.\s*(?:[А-ЯЁA-Z«"(].*)?|\s+[А-ЯЁA-Z«"(].*|)$/u.exec(line);
    return heading ? [heading[1]] : [];
  }));
  const actual = new Set(parsed.articles.map(article => article.number));
  const missing = [...expected].filter(number => !actual.has(number));
  if (missing.length) parsed.issues.push({ line: missing.join(', '), reason: 'При разборе потеряны статьи, явно названные в исходнике' });
}

export interface SourceReader {
  readonly stats: { parsed: number; reused: number };
  read(text: string, meta: SourceMeta, overrides: Overrides): ParsedLaw;
}

/** One source in, a validated parse out. Cache keys cover content, grammar and relevant manual corrections. */
export function createSourceReader(options: { cacheDir?: string; revision?: string } = {}): SourceReader {
  const revision = options.revision ?? parserRevision();
  const stats = { parsed: 0, reused: 0 };
  if (options.cacheDir) mkdirSync(options.cacheDir, { recursive: true });
  return {
    stats,
    read(text, meta, overrides) {
      const { id, format, joinedPoints, subpoints, subheadings, points, tableHeadings, headings } = meta;
      const settings = { joinedPoints, subpoints, subheadings, points, tableHeadings, headings };
      const corrections = Object.fromEntries(Object.entries(overrides).filter(([article]) => article.startsWith(id + '-')));
      const key = digest(JSON.stringify({ revision, id, format, settings, corrections, text }));
      const path = options.cacheDir ? join(options.cacheDir, key + '.json') : undefined;
      if (path && existsSync(path)) {
        try {
          const cached = JSON.parse(readFileSync(path, 'utf8')) as { result: ParsedLaw; digest: string };
          if (cached.result && cached.digest === digest(JSON.stringify(cached.result)) && cached.result.articles.length && !cached.result.issues.length) {
            stats.reused++;
            return cached.result;
          }
        } catch { /* A missing or damaged cache is a cache miss, never a successful import. */ }
      }
      stats.parsed++;
      const result = parseLawText(text, id, format, settings);
      const fixed = applyOverrides(result.articles, result.issues, corrections);
      result.issues = [...fixed.issues, ...fixed.stale];
      validateCoverage(text, result);
      if (path && !result.issues.length) {
        const temporary = path + '.' + process.pid + '.tmp';
        writeFileSync(temporary, JSON.stringify({ result, digest: digest(JSON.stringify(result)) }));
        renameSync(temporary, path);
      }
      return result;
    },
  };
}
