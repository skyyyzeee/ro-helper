// @vitest-environment node
import { describe, expect, it } from 'vitest';
import digests from '../data/charters.json';
import { PACKS, TVERSKOI_PACK } from '../data/bundled';
import { charterCards, pointArticle, type CharterDigest } from './charter';

const all = digests as unknown as Record<string, CharterDigest>;

describe('charter digests', () => {
  it('rest on points that are in the charters, for an organisation of the server', () => {
    for (const [server, digest] of Object.entries(all)) {
      const pack = PACKS[server];
      expect(pack, server).toBeDefined();
      for (const [organization, sections] of Object.entries(digest.organizations)) {
        expect(pack.organizations.some((o) => o.id === organization), `${server}/${organization}`).toBe(true);
        for (const section of sections) {
          const document = pack.documents.find((d) => d.id === section.document);
          expect(document, `${server}/${section.document}`).toBeDefined();
          expect(digest.edited[section.document], `${server}/${section.document} edited`).toBeTruthy();
          for (const point of section.points) expect(pointArticle(document!, point), `${server}/${section.document} п. ${point}`).toBeDefined();
          expect(section.items?.length || section.text, `${server}/${organization}/${section.kind}`).toBeTruthy();
        }
      }
    }
  });

  it('give an organisation its cards with the articles they cite', () => {
    const cards = charterCards(TVERSKOI_PACK, all.tverskoi, 'mvd');
    expect(cards.map((c) => c.kind)).toEqual(['ranks', 'chain', 'address', 'hours', 'penalties']);
    expect(cards[0].items).toContain('Генерал');
    expect(cards[0].articles.map((a) => a.number)).toEqual(['15.1']);
    expect(cards.every((c) => !c.stale)).toBe(true);
  });

  it('point a chapter-numbered charter by its chapter', () => {
    const gov = TVERSKOI_PACK.documents.find((d) => d.id === 'ch-gov')!;
    expect(pointArticle(gov, '1')).toBeUndefined();
    expect(pointArticle(gov, 'III/1')?.chapter).toBe('III');
  });

  it('flag a charter edited after its digest, and give nothing without one', () => {
    const digest: CharterDigest = { ...all.tverskoi, edited: { ...all.tverskoi.edited, 'ch-mvd': '2020-01-01T00:00:00+03:00' } };
    expect(charterCards(TVERSKOI_PACK, digest, 'mvd').every((c) => c.stale)).toBe(true);
    expect(charterCards(TVERSKOI_PACK, all.tverskoi, 'opg')).toEqual([]);
    expect(charterCards(TVERSKOI_PACK, undefined, 'mvd')).toEqual([]);
  });
  it('resolves an exact source id when a forum chapter repeats a point number', () => {
    const discipline = PACKS.kutuzovskiy.documents.find((document) => document.id === 'ch-army-discipline')!;
    const repeated = discipline.articles.filter((article) => article.chapter === '3' && article.number === '3.2');
    expect(repeated).toHaveLength(2);
    expect(pointArticle(discipline, '3/3.2')).toBeUndefined();
    for (const article of repeated) expect(pointArticle(discipline, article.id)).toBe(article);
  });

  it('links the army schedule and hospital hours to the current charter sections', () => {
    const pack = PACKS.kutuzovskiy;
    const army = charterCards(pack, all.kutuzovskiy, 'army');
    const hours = army.find(card => card.kind === 'hours')!;
    expect(army.every(card => !card.stale && card.articles.length === card.points.length)).toBe(true);
    expect(hours.articles.slice(1).map(article => article.chapter)).toEqual(['5', '5', '5', '5']);
    expect(hours.text).toContain('выходные 10:00–22:00');
    const hospitalHours = charterCards(pack, all.kutuzovskiy, 'hospital').find(card => card.kind === 'hours')!;
    expect(hospitalHours.stale).toBe(false);
    expect(hospitalHours.text).toContain('Пн–Пт 13:00–23:00');
  });

  it('links the Кутузовский police digest to the rank table and the correct duplicate point numbers', () => {
    const cards = charterCards(PACKS.kutuzovskiy, all.kutuzovskiy, 'mvd');
    expect(cards).toHaveLength(5);
    expect(cards.every(card => !card.stale && card.articles.length === card.points.length)).toBe(true);
    const ranks = cards.find(card => card.kind === 'ranks')!;
    expect(ranks.items).toHaveLength(18);
    for (const rank of ranks.items!) expect(ranks.table?.join(' ')).toContain(rank);
    const chain = cards.find(card => card.kind === 'chain')!;
    expect(chain.articles.map(a => a.chapter)).toEqual(['9', '9', '9']);
    expect(chain.articles[1].parts[0].text).toContain('выполнять приказы');
    expect(cards.find(card => card.kind === 'hours')?.text).toContain('12:00');
    expect(cards.find(card => card.kind === 'penalties')?.articles.at(-1)?.number).toBe('6.17');
  });

  it('flags an undated source change by hash, even when the last edit date is unchanged', () => {
    const pack = structuredClone(TVERSKOI_PACK);
    const source = pack.documents.find(document => document.id === 'ch-mvd')!.source;
    source.contentHash = 'changed-without-date';
    expect(charterCards(pack, all.tverskoi, 'mvd').every(card => card.stale)).toBe(true);
  });

});
