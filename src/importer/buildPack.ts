import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { PACK_FORMAT, type CalculatorRules, type ChangeEntry, type Dictionary, type DocumentCategory, type DocumentKind, type LawDocument, type Organization, type ServerPack } from '../core/model';
import { type LawFormat, type ParseIssue } from './lawText';
import { type Overrides } from './overrides';
import { createSourceReader, type SourceReader } from './source';

/** Contents of `<id>.meta.json` next to each `<id>.txt` snapshot. */
export interface SourceMeta {
  catalog?: string;
  postIds?: number[];
  postIndexes?: number[];
  checkedAt?: string;
  editDateKnown?: false;
  availability?: 'unavailable';
  id: string;
  short: string;
  title: string;
  aliases: string[];
  kind: DocumentKind;
  category: DocumentCategory;
  format: LawFormat;
  unit?: 'point';
  /** Points docs: «list» keeps sub-points (5.1.1) inside their point (5.1) as its list, each on one line. */
  subpoints?: 'list';
  joinedPoints?: boolean;
  /** Points docs: «titles» takes a capitalised line after a finished sentence for a sub-heading of what follows (МВД Тверского). */
  subheadings?: 'titles';
  /** Points docs: «numbered» takes «1. …» lines for points beside «5.1» ones (ФСБ Арбатского). */
  points?: 'numbered';
  /** Sections docs: a pattern for the section titles where the forum's marks do not tell them (see `parseSectionsText`). */
  headings?: string;
  tableHeadings?: boolean;
  thread: number;
  /** Same-thread forum posts with maps that cannot be represented as law text. */
  mapPostIds?: number[];
  url: string;
  posted: string;
  lastEdited: string;
  snapshotAt: string;
}

export interface ServerSources {
  id: string;
  name: string;
  status: 'active' | 'soon';
  /** Document order in the pack (and in the menu). */
  documents: string[];
}

export interface BuildResult {
  pack: ServerPack;
  issues: (ParseIssue & { document?: string })[];
}

/**
 * Builds a server pack from `<serverDir>/sources/*.txt` snapshots and their metadata,
 * then lays the manual fixes from `<serverDir>/overrides.json` over the parser output.
 * A document the whole project shares (the rules are the same on every server) is kept once, in
 * `<serverDir>/../_shared/sources` — read from there when the server has no snapshot of its own.
 */
export function buildPack(serverDir: string, server: ServerSources, reader: SourceReader = createSourceReader()): BuildResult {
  const sourcesDir = join(serverDir, 'sources');
  const sharedDir = join(serverDir, '..', '_shared', 'sources');
  const readJson = <T,>(file: string, fallback: T): T => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
  const overrides = readJson<Overrides>(join(serverDir, 'overrides.json'), {});
  const synonyms = readJson<Record<string, string[]>>(join(serverDir, 'synonyms.json'), {});
  const organizations = readJson<Organization[]>(join(serverDir, 'organizations.json'), []);
  // The intents of queries are the players' words, the same on every server (ADR 0004).
  const dictionary = readJson<Dictionary | undefined>(join(serverDir, '..', 'intents.json'), undefined);
  // A server whose codes have not been described yet is searched without a calculator.
  const calculatorFile = join(serverDir, 'calculator.json');
  const calculator = existsSync(calculatorFile) ? (JSON.parse(readFileSync(calculatorFile, 'utf8')) as CalculatorRules) : undefined;
  const issues: BuildResult['issues'] = [];
  const documents: LawDocument[] = [];

  for (const id of server.documents) {
    // Keep each snapshot with its own metadata. A half-written local pair must not borrow the shared half.
    const ownMeta = join(sourcesDir, `${id}.meta.json`);
    const ownText = join(sourcesDir, `${id}.txt`);
    const dir = existsSync(ownMeta) || existsSync(ownText) ? sourcesDir : sharedDir;
    const metaFile = join(dir, `${id}.meta.json`);
    const textFile = join(dir, `${id}.txt`);
    if (!existsSync(metaFile) || !existsSync(textFile)) {
      issues.push({ document: id, line: id, reason: 'Не найдена полная пара исходников (.txt и .meta.json)' });
      continue;
    }
    const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as SourceMeta;
    const text = readFileSync(textFile, 'utf8');
    if (meta.id !== id || !text.trim()) {
      issues.push({ document: id, line: id, reason: 'Пустой текст или неверный id в метаданных' });
      continue;
    }
    const parsed = reader.read(text, meta, overrides);
    issues.push(...parsed.issues.map((issue) => ({ ...issue, document: id })));
    documents.push({
      id: meta.id,
      short: meta.short,
      title: meta.title,
      aliases: meta.aliases,
      kind: meta.kind,
      category: meta.category,
      ...(meta.unit ? { unit: meta.unit } : {}),
      source: {
        ...(meta.availability ? { availability: meta.availability } : {}),
        ...(meta.checkedAt ? { checkedAt: meta.checkedAt } : {}),
        ...(meta.editDateKnown === false ? { editDateKnown: false as const } : {}),
        contentHash: createHash('sha256').update(text.replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim()).digest('hex'),
        ...(meta.mapPostIds?.length ? { mapPostIds: meta.mapPostIds } : {}),
        thread: meta.thread, url: meta.url, posted: meta.posted, lastEdited: meta.lastEdited, snapshotAt: meta.snapshotAt,
      },
      chapters: parsed.chapters,
      articles: parsed.articles,
    });
  }

  const knownArticles = new Set(documents.flatMap((d) => d.articles.map((a) => a.id)));
  for (const articleId of Object.keys(overrides)) {
    if (!knownArticles.has(articleId)) issues.push({ article: articleId, line: articleId, reason: 'Правка для несуществующей статьи' });
  }

  const knownDocuments = new Set(server.documents);
  for (const organization of organizations) {
    for (const id of organization.documents) {
      if (!knownDocuments.has(id)) issues.push({ line: organization.name, reason: `Организация ссылается на неизвестный документ «${id}»` });
    }
  }

  // The pack version is the time of the newest law edit it contains, so it only changes when a law does — or of the
  // newest changelog entry, where an import found changes older than the version already out (see the importer's cli).
  const changes = readJson<ChangeEntry[]>(join(serverDir, 'changelog.json'), []);
  const version =
    [...documents.map((d) => d.source.lastEdited), ...changes.map((c) => c.version)].sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ??
    '0000-00-00';
  const info = { id: server.id, name: server.name, status: server.status };
  return { pack: { format: PACK_FORMAT, server: info, ...(calculator ? { calculator } : {}), organizations, version, changes, documents, synonyms, ...(dictionary ? { dictionary } : {}) }, issues };
}
