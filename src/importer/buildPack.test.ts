// @vitest-environment node
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TVERSKOI_PACK } from '../data/bundled';
import { buildPack } from './buildPack';
import { TVERSKOI } from './servers';

describe('the documents of the whole project, kept once', () => {
  it('reports a missing snapshot or a local snapshot with no text', () => {
    const dir = mkdtempSync(join(tmpdir(), 'build-pack-incomplete-'));
    const serverDir = join(dir, 'one');
    const server = { id: 'one', name: 'Один', status: 'active' as const, documents: ['rules-main'] };
    expect(buildPack(serverDir, server).issues).toMatchObject([{ document: 'rules-main' }]);
    const shared = join(dir, '_shared', 'sources');
    const local = join(serverDir, 'sources');
    mkdirSync(shared, { recursive: true });
    mkdirSync(local, { recursive: true });
    const fixtures = join(import.meta.dirname, '..', '..', 'data', '_shared', 'sources');
    for (const ext of ['txt', 'meta.json']) {
      copyFileSync(join(fixtures, `rules-main.${ext}`), join(shared, `rules-main.${ext}`));
    }
    copyFileSync(join(shared, 'rules-main.meta.json'), join(local, 'rules-main.meta.json'));
    expect(buildPack(serverDir, server).issues).toMatchObject([{ document: 'rules-main' }]);
  });

  it('reads a rules document from data/_shared when the server has no snapshot of its own', () => {
    const root = join(import.meta.dirname, '..', '..');
    const dir = mkdtempSync(join(tmpdir(), 'build-pack-'));
    const serverDir = join(dir, 'one');
    const sharedDir = join(dir, '_shared', 'sources');
    mkdirSync(join(serverDir, 'sources'), { recursive: true });
    mkdirSync(sharedDir, { recursive: true });
    for (const ext of ['txt', 'meta.json']) {
      copyFileSync(join(root, 'data', '_shared', 'sources', `rules-main.${ext}`), join(sharedDir, `rules-main.${ext}`));
    }
    const { pack, issues } = buildPack(serverDir, { id: 'one', name: 'Один', status: 'active', documents: ['rules-main'] });
    expect(issues).toEqual([]);
    expect(pack.documents.map((d) => d.id)).toEqual(['rules-main']);
    // A server's own snapshot of the same document wins over the shared one.
    mkdirSync(join(serverDir, 'sources'), { recursive: true });
    copyFileSync(join(root, 'data', '_shared', 'sources', 'rules-gov.txt'), join(serverDir, 'sources', 'rules-main.txt'));
    const meta = JSON.parse(readFileSync(join(sharedDir, 'rules-main.meta.json'), 'utf8'));
    writeFileSync(join(serverDir, 'sources', 'rules-main.meta.json'), JSON.stringify({ ...meta, title: 'Правила сервера' }));
    const own = buildPack(serverDir, { id: 'one', name: 'Один', status: 'active', documents: ['rules-main'] });
    expect(own.issues).toEqual([]);
    expect(own.pack.documents[0].title).toBe('Правила сервера');
  });
});

describe('bundled Тверской pack', () => {
  it('is exactly what the importer builds from the saved snapshots (run `npm run import` after changing sources)', () => {
    const root = join(import.meta.dirname, '..', '..');
    const { pack, issues } = buildPack(join(root, 'data', 'tverskoi'), TVERSKOI);
    expect(issues).toEqual([]);
    // Only when the pack was built is the importer's to set, as it saves the pack.
    const { built, ...bundled } = TVERSKOI_PACK;
    expect(built).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(bundled).toEqual(pack);
  });

  it('carries the source and the date the law is current as of', () => {
    const uk = TVERSKOI_PACK.documents.find((d) => d.id === 'uk');
    expect(uk?.source).toMatchObject({ thread: 1176, lastEdited: '2026-11-16T04:23:24+03:00' });
    expect(uk).toMatchObject({ kind: 'penal-code', category: 'codes' });
    expect(TVERSKOI_PACK.documents.find((d) => d.id === 'koap')?.source.lastEdited).toBe('2026-11-16T04:23:24+03:00');
    expect(TVERSKOI_PACK.documents.find((d) => d.id === 'pdd')?.source.lastEdited).toBe('2026-10-19T07:25:45+03:00');
    // Never edited since posting: current as of the post itself.
    expect(TVERSKOI_PACK.documents.find((d) => d.id === 'fz16-fsvng')?.source).toMatchObject({ thread: 26674, lastEdited: '2026-10-19T06:42:54+03:00' });
    expect(TVERSKOI_PACK.server).toEqual({ id: 'tverskoi', name: 'Тверской', status: 'active' });
    // The laws and charters checked on 27 September were edited from 21 to 26 September — before the version already
    // out (the project rules, dated by the check at 21:58) — so their entry, and the version, are the time of the import;
    // so are the documents of the organisations added after them, posted long before.
    expect(TVERSKOI_PACK.version).toBe(TVERSKOI_PACK.changes[0].version);
    expect(TVERSKOI_PACK.changes.some(entry => ['fz13', 'msk-property', 'ch-gibdd', 'ch-hospital'].every(id => entry.documents.some(document => document.documentId === id)))).toBe(true);
    expect(TVERSKOI_PACK.changes.some(entry => entry.documents.some(document => document.documentId === 'rules-elections'))).toBe(true);
    const verifiedLaws = TVERSKOI_PACK.changes.find((entry) => entry.version === '2026-11-24T04:32:13.002Z')!;
    expect(verifiedLaws.documents.map((d) => d.documentId)).toEqual(['uk', 'koap', 'fz7', 'ch-army', 'ch-army-discipline', 'ch-army-structure', 'rules-main', 'rules-war']);
    const upkIndex = TVERSKOI_PACK.changes.findIndex((entry) => entry.version === '2026-11-23T21:33:42.568Z');
    expect(upkIndex).toBeGreaterThan(0);
    expect(TVERSKOI_PACK.changes[upkIndex].documents.map((d) => d.documentId)).toEqual(['upk']);
    expect(TVERSKOI_PACK.changes[upkIndex].documents[0].articles.map((a) => (a.after ?? a.before)!.number)).toEqual(['52', '78', '80.8', '85']);
    const history = TVERSKOI_PACK.changes.slice(upkIndex + 1).filter((entry) => Date.parse(entry.version) >= Date.parse('2026-09-24T15:52:15+03:00'));
    expect(TVERSKOI_PACK.documents.find((d) => d.id === 'ch-mvd')?.source).toMatchObject({ thread: 27660 });
    expect(history.map((c) => c.version)).toEqual([
      '2026-11-16T04:23:24+03:00', '2026-11-08T13:54:26+03:00', '2026-11-06T17:00:00+03:00', '2026-11-05T20:28:38+03:00', '2026-11-05T18:37:46+03:00', '2026-11-02T07:07:02+03:00', '2026-10-24T09:57:39+03:00', '2026-10-24T07:05:08+03:00', '2026-10-20T06:27:48+03:00', '2026-10-12T17:39:07+03:00', '2026-10-08T03:59:49+03:00', '2026-09-27T23:04:03+03:00', '2026-09-27T22:38:20+03:00', '2026-09-27T21:58:06+03:00',
    ]);
    expect(history[0].documents.map((d) => d.documentId)).toEqual([
      'uk', 'koap', 'upk', 'fkz1', 'fkz4', 'fz10', 'ch-mvd', 'ch-news', 'rules-main', 'rules-gov', 'rules-crime', 'rules-leaders', 'rules-robbery',
    ]);
    // Checked on 11 November: four of the project rules edited on 8 November (the forum rules got points 2.6.1–2.6.5).
    expect(history[1].documents.map((d) => `${d.documentId}:${d.kind}`)).toEqual(['rules-main:changed', 'rules-gov:changed', 'rules-bank:changed', 'rules-forum:changed']);
    // Checked on 6 November: a new edition of the КоАП (a chapter on transport, the chapters after it renumbered) and of
    // 4-ФЗ with no edit date on the forum — dated by the check; the army charters edited; the ГИБДД and «Вести Москвы»
    // charters in new threads; the СК regulations posted anew (two new, «обращения граждан» rewritten, five gone);
    // two laws of the base not taken before.
    expect(history[2].documents.map((d) => `${d.documentId}:${d.kind}`)).toEqual([
      'koap:changed', 'fkz-assembly:added', 'fz4:changed', 'fz17:added', 'ch-gibdd:changed', 'ch-army:changed', 'ch-army-discipline:changed',
      'sk-structure:added', 'sk-service:added', 'sk-appeals:changed', 'ch-news:changed',
      'sk-main:removed', 'sk-gsu:removed', 'sk-inspections:removed', 'sk-uniform:removed', 'sk-kso:removed',
    ]);
    expect(history[3].documents.map((d) => d.documentId)).toEqual(['uk']);
    // Checked again on 5 November: the УПК heavily rewritten (10 articles added), the disciplinary codes and the army
    // charters edited; the forum gives no edit date — dated by the check.
    expect(history[4].documents.map((d) => d.documentId)).toEqual(['upk', 'ethics', 'fkz2', 'fz8', 'fz10', 'ch-army', 'ch-army-discipline', 'ch-army-guard', 'ch-army-structure']);
    // Checked again on 2 November: the codes, 3-ФЗ and 13-ФЗ, «О собственности», the hospital charter and three of
    // the project rules rewritten; the forum gives no edit date — dated by the check.
    expect(history[5].documents.map((d) => d.documentId)).toEqual(['const', 'uk', 'koap', 'upk', 'fz3', 'fz13', 'msk-property', 'ch-hospital', 'rules-main', 'rules-gov', 'rules-leaders']);
    // Checked again on 24 October: the army and «Вести Москвы» charters rewritten, «Вести Москвы» in a new thread, and ФЗ-8
    // back in its old thread, which the forum gives no edit date — dated by the check.
    expect(history[6].documents.map((d) => d.documentId)).toEqual(['fz8', 'ch-army', 'ch-news']);
    // Checked on 24 October: the МВД charter (6 points added) and the server's rules were edited.
    expect(history[7].documents.map((d) => d.documentId)).toEqual(['ch-mvd', 'rules-server']);
    // Checked on 20 October: the УК (new ст. 13.1 and 101.1, ст. 107 repealed), КоАП (ст. 10.2 repealed), ПДД, charters and project rules were edited.
    expect(history[8].documents.map((d) => d.documentId)).toEqual(
      expect.arrayContaining(['uk', 'koap', 'pdd', 'fz16-fsvng', 'msk-property', 'ch-mvd', 'ch-army-discipline', 'ch-hospital', 'rules-main', 'rules-gov', 'rules-martial', 'rules-supply', 'rules-robbery', 'rules-fort']),
    );
    expect(history[8].documents).toHaveLength(14);
    // Checked on 12 October: the ГИБДД charter lost its point 2.6 (the office uniform), the guard charter and the project rules were edited.
    expect(history[9].documents.map((d) => d.documentId)).toEqual(expect.arrayContaining(['ch-gibdd', 'ch-army-guard', 'rules-main', 'rules-gov']));
    // Checked on 8 October: the УК's new ст. 64.1 came with no later edit date on the forum — dated by the check.
    expect(history[10].documents.map((d) => d.documentId)).toEqual(expect.arrayContaining(['uk', 'koap', 'ch-hospital', 'rules-main']));
    expect(history[11].documents.map((d) => d.documentId)).toEqual(['ch-army-structure', 'ch-army-id', 'ch-gov']);
    expect(history[12].documents.some((d) => d.documentId === 'uk')).toBe(true);
    expect(history[13].documents.every((d) => d.documentId.startsWith('rules-'))).toBe(true);
    expect(TVERSKOI_PACK.changes[0].documents.map(d => d.documentId)).toEqual(['fkz1', 'fkz4', 'msk-property', 'ch-army', 'rules-main', 'rules-server']);
  });

  it('holds the legislative base, the charters of the organisations and the project rules: 74 documents', () => {
    expect(TVERSKOI_PACK.documents.map((d) => d.short)).toEqual([
      'Конституция', 'УК', 'КоАП', 'ПДД', 'УПК', 'ТК', 'Этика',
      '1-ФКЗ', '2-ФКЗ', '3-ФКЗ', '4-ФКЗ', '5-ФКЗ', 'ФКЗ',
      '1-ФЗ', '2-ФЗ', '3-ФЗ', '4-ФЗ', '5-ФЗ', '6-ФЗ', '7-ФЗ', '8-ФЗ', '9-ФЗ', '10-ФЗ', '11-ФЗ', '12-ФЗ', '13-ФЗ', '14-ФЗ', '15-ФЗ', '16-ФЗ', '16-ФЗ', '17-ФЗ',
      'Постановление', 'Положение',
      'Москва', 'Москва', 'Москва', 'Москва',
      'Устав', 'Устав', 'Регламент', 'Устав', 'Устав', 'Устав',
      'Положение', 'Порядок',
      'Положение', 'Положение', 'Положение', 'Положение', 'Положение', 'Положение',
      'Устав', 'Устав', 'Устав',
      'Регламент', 'Положение', 'Положение', 'Правила',
      'Правила', 'Правила', 'Правила', 'Правила', 'Правила', 'Правила', 'Правила', 'Правила', 'Правила', 'Правила', 'Правила', 'Правила', 'Правила',
      'Правила', 'Правила', 'Правила',
    ]);
    expect(TVERSKOI_PACK.documents.filter((d) => d.kind === 'penal-code').map((d) => d.id)).toEqual(['uk', 'koap']);
    const byCategory = (category: string) => TVERSKOI_PACK.documents.filter((d) => d.category === category).length;
    expect(['codes', 'fkz', 'fz', 'moscow', 'charters', 'rules'].map(byCategory)).toEqual([7, 6, 20, 4, 21, 16]);
    expect(TVERSKOI_PACK.documents.filter((d) => d.source.availability === 'unavailable').map((d) => d.id)).toEqual([
      'fkz-assembly', 'fz9', 'prosecutor-org',
    ]);
    // Every organisation's documents are in the pack now.
    for (const organization of TVERSKOI_PACK.organizations) {
      for (const id of organization.documents) expect(TVERSKOI_PACK.documents.map((d) => d.id)).toContain(id);
    }
  });

  it('lists the thirteen organisations to choose from, each pointing at Тверской documents', () => {
    expect(TVERSKOI_PACK.organizations.map((o) => o.name)).toEqual([
      'МВД', 'ГИБДД', 'ФСБ', 'ФСО', 'Армия / Росгвардия', 'Следственный комитет', 'Прокуратура',
      'Суд', 'Правительство', 'Больница', 'Вести Москвы', 'ОПГ', 'Без организации',
    ]);
    expect(TVERSKOI_PACK.organizations.find((o) => o.id === 'gibdd')?.documents).toEqual(['pdd', 'koap', 'fz15', 'ch-gibdd', 'fz6', 'mvd-units-order']);
  });
});
