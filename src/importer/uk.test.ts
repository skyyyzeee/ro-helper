// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseLawText } from './lawText';

const root = join(import.meta.dirname, '..', '..');
const text = readFileSync(join(root, 'data', 'tverskoi', 'sources', 'uk.txt'), 'utf8');
const uk = parseLawText(text, 'uk', 'criminal-code');
const article = (number: string) => {
  const found = uk.articles.find((a) => a.number === number);
  if (!found) throw new Error(`ст. ${number} not parsed`);
  return found;
};

describe('Уголовный кодекс Тверского (real forum text)', () => {
  it('reads every chapter and article of the saved edition', () => {
    expect(uk.chapters).toHaveLength(28);
    expect(uk.articles).toHaveLength(170);
    expect(new Set(uk.issues.map((issue) => issue.article))).toEqual(new Set(['uk-153', 'uk-155']));
  });

  it('keeps numbered notes after the offences and sanctions', () => {
    const refusal = article('154');
    expect(refusal.parts.map(({ number }) => number)).toEqual(['1', '2']);
    expect(refusal.parts[1].punishment?.alternatives).toEqual([{ kind: 'imprisonment', months: 50 }]);
    expect(refusal.notes.map(({ label }) => label)).toEqual(['Примечание 1', 'Примечание 2', 'Примечание 3', 'Примечание 4']);
    expect(refusal.notes[3].text).toContain('Неявка по вызову прокурора');
  });

  it('preserves numbered parts and lettered points of ст. 87 Кража', () => {
    const theft = article('87');
    expect(theft).toMatchObject({ title: 'Кража', chapter: '19' });
    expect(theft.parts.map((part) => part.number)).toEqual(['1', '2']);
    expect(theft.parts[1].points.map((point) => point.marker)).toEqual(['а', 'б']);
    expect(theft.parts[1].punishment?.alternatives).toEqual([
      { kind: 'fine', max: 90000 },
      { kind: 'imprisonment', months: 40 },
    ]);
  });

  it('reads Бандитизм under ст. 102 with federal jurisdiction and a 50-month term', () => {
    expect(article('102')).toMatchObject({ title: 'Бандитизм' });
    expect(article('102').parts[0]).toMatchObject({
      number: '1',
      jurisdiction: ['Ф'],
      stars: { min: 5, max: 5 },
      punishment: { alternatives: [{ kind: 'imprisonment', months: 50 }] },
    });
    expect(article('157').title).toBe('Посягательство на жизнь сотрудника правоохранительного органа');
  });
});

describe('УК with sanctions on the next line', () => {
  it('keeps jurisdiction, stars and punishment together for numbered and unnumbered offences', () => {
    const source = [
      'Статья 71. Убийство',
      '[Р/Ф] [★★★] Убийство -',
      'наказывается лишением свободы на срок до 30 месяцев.',
      'Статья 102. Бандитизм',
      '1. [Ф] [★★★★★] Создание банды -',
      'наказываются лишением свободы на срок до 50 месяцев.',
    ].join('\n');
    const parsed = parseLawText(source, 'uk', 'criminal-code');
    expect(parsed.issues).toEqual([]);
    expect(parsed.articles.map((article) => article.parts)).toEqual([
      [expect.objectContaining({
        number: '1', text: 'Убийство', jurisdiction: ['Р', 'Ф'], stars: { min: 3, max: 3 },
        punishment: { alternatives: [{ kind: 'imprisonment', months: 30 }], additional: [] },
      })],
      [expect.objectContaining({
        number: '1', text: 'Создание банды', jurisdiction: ['Ф'], stars: { min: 5, max: 5 },
        punishment: { alternatives: [{ kind: 'imprisonment', months: 50 }], additional: [] },
      })],
    ]);
  });
});

describe('Уголовный кодекс Арбатского', () => {
  const parsed = parseLawText(readFileSync(join(root, 'data', 'arbatskiy', 'sources', 'uk.txt'), 'utf8'), 'uk', 'criminal-code');

  it('reads article 228 without turning the exception into a charge', () => {
    expect(parsed.issues).toEqual([]);
    const article = parsed.articles.find(a => a.number === '228')!;
    expect(article.parts.map(part => part.number)).toEqual(['1', '2', '3', '4']);
    expect(article.parts[2].punishment?.alternatives).toEqual([{ kind: 'fine', max: 70000 }, { kind: 'imprisonment', months: 40 }]);
    expect(article.parts[3].punishment?.alternatives).toEqual([{ kind: 'imprisonment', months: 50 }]);
    expect(article.notes.map(note => note.label)).toEqual(['Примечание', 'Исключение']);
  });

  it('reads both alternatives for refusal to pay the fine under article 315.1', () => {
    const article = parsed.articles.find(a => a.number === '315.1')!;
    expect(article.parts).toHaveLength(1);
    expect(article.parts[0].punishment?.alternatives).toEqual([
      { kind: 'fine-multiple', multiplier: 2 },
      { kind: 'imprisonment', months: 30 },
    ]);
  });
});

describe('Уголовный кодекс Кутузовского: the mark and the wanted priority in the heading', () => {
  it('reads «Приоритет розыска - 2» with a dash the same as «Приоритет розыска 2»', () => {
    const source = [
      'Статья 6.1 (Р) Умышленное нанесение телесных повреждений.',
      'Приоритет розыска - 2',
      'Наказание: До 20 месяцев лишения свободы.',
      'Статья 10.3 (Ф/Р) Кража.',
      'Приоритет розыска 3',
      'Наказание: До 30 месяцев лишения свободы.',
    ].join('\n');
    const parsed = parseLawText(source, 'uk', 'criminal-code');
    expect(parsed.issues).toEqual([]);
    expect(parsed.articles.map((article) => article.parts)).toEqual([
      [expect.objectContaining({ jurisdiction: ['Р'], stars: { min: 2, max: 2 }, punishment: expect.anything() })],
      [expect.objectContaining({ jurisdiction: ['Ф', 'Р'], stars: { min: 3, max: 3 }, punishment: expect.anything() })],
    ]);
  });

  it('keeps lines under the heading («Исключение: …», a list of acts) in the one offence that carries the mark', () => {
    const source = [
      'Статья 6.8 (Р) Умышленное нанесение телесных повреждений животному.',
      'Исключение: законная охота и рыбалка.',
      'Приоритет розыска - 2',
      'Наказание: До 20 месяцев лишения свободы.',
      'Статья 16.13 (Ф/С) Уклонение от расследования, задержания и суда:',
      'Попытка скрыться либо скрыть подозреваемого;',
      'Увольнение с работы;',
      'Приоритет розыска 5',
      'Наказание: До 50 месяцев лишения свободы с созданием записи о судимости.',
    ].join('\n');
    const parsed = parseLawText(source, 'uk', 'criminal-code');
    expect(parsed.issues).toEqual([]);
    expect(parsed.articles.map((article) => article.parts)).toEqual([
      [expect.objectContaining({ text: 'Исключение: законная охота и рыбалка.', jurisdiction: ['Р'], stars: { min: 2, max: 2 }, punishment: expect.anything() })],
      [expect.objectContaining({ text: 'Попытка скрыться либо скрыть подозреваемого; Увольнение с работы;', jurisdiction: ['Ф', 'С'], stars: { min: 5, max: 5 } })],
    ]);
  });

  it('gives every punishable article of the real code its mark and its wanted priority', () => {
    const kutuzovskiy = parseLawText(readFileSync(join(root, 'data', 'kutuzovskiy', 'sources', 'uk.txt'), 'utf8'), 'uk', 'criminal-code');
    const missing = kutuzovskiy.articles
      .filter((a) => a.parts.some((part) => part.punishment))
      .filter((a) => a.parts.some((part) => part.punishment && (!part.jurisdiction || !part.stars)))
      .map((a) => a.number);
    expect(missing).toEqual([]);
  });
});
