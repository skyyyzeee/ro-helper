// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { KUTUZOVSKIY_PACK } from '../data/bundled';
import { bringsRecord, calculateCriminal, type ChargeItem, type Mode, type Stage } from './calculator';
import { formatRubles } from './format';
import { calculateDetention } from './detention';

const rules = KUTUZOVSKIY_PACK.calculator!;
const uk = KUTUZOVSKIY_PACK.documents.find((d) => d.id === 'uk')!;

/** «10.3» → a charge from the real Кутузовский УК, where an article carries one punishment. */
function charge(number: string, stage: Stage = 'done'): ChargeItem {
  const article = uk.articles.find((a) => a.number === number)!;
  return { article, document: uk, part: article.parts.find((p) => p.punishment)!, stage };
}
const calc = (numbers: (string | ChargeItem)[], mode: Mode = 'custody', priority?: number) =>
  calculateCriminal(numbers.map((n) => (typeof n === 'string' ? charge(n) : n)), mode, rules, priority);

describe('the Кутузовский calculator', () => {
  it('reads the article: the jurisdiction in the heading, the wanted priority and the term', () => {
    const theft = charge('10.3');
    expect(theft.part.text).toMatch(/^Кража/);
    expect(theft.part.jurisdiction).toEqual(['Ф', 'Р']);
    expect(theft.part.stars).toEqual({ min: 3, max: 3 });
    expect(theft.part.punishment?.alternatives).toEqual([{ kind: 'imprisonment', months: 30 }]);
  });

  it('keeps a criminal record as an addition to the punishment', () => {
    const robbery = charge('10.6');
    expect(robbery.part.punishment?.additional).toContain('запись о судимости');
  });

  it('uses the renumbered chapter 16 and excludes the repealed article', () => {
    const repealed = uk.articles.find((article) => article.number === '16.8')!;
    expect(repealed.parts.some((part) => part.punishment)).toBe(false);
    const falseReport = charge('16.9');
    expect(falseReport.part.text).toMatch(/^Заведомо ложный донос/);
    expect(falseReport.part.jurisdiction).toEqual(['Ф', 'Р', 'С']);
    expect(falseReport.part.stars).toEqual({ min: 2, max: 2 });
    expect(calc([falseReport], 'custody', 2)).toMatchObject({ term: 20, stars: 2 });
  });

  it('lets the strictest charge absorb the rest (УК ст. 5.2 ч. 3)', () => {
    const result = calc(['10.1', '10.3']); // 10 and 30 months
    expect(result.combine).toBe('absorption');
    expect(result.term).toBe(30);
    expect(result.explanation[0]).toBe('ст. 10.3 поглощает ст. 10.1 — УК ст. 5.2 ч. 3');
  });

  it('adds ст. 17.3 on top of the strictest punishment (УК ст. 5.2 ч. 4)', () => {
    // ст. 10.1 — 10 месяцев, ст. 17.3 — 30: together 40, under the cap.
    const withInsult = calc(['10.1', { ...charge('17.3'), duringProcedure: true }]);
    expect(withInsult.term).toBe(40);
    expect(withInsult.explanation.some((line) => line.includes('добавлена к самому строгому один раз'))).toBe(true);
  });

  it('adds a confirmed procedural insult outside the ordinary cap', () => {
    const result = calc(['10.3', { ...charge('17.3'), duringProcedure: true }]);
    expect(result).toMatchObject({ term: 60, capped: false });
    expect(calc(['10.3', '17.3']).term).toBe(30);
  });

  it('uses the wanted priority set by the officer under article 5.7 part 3', () => {
    expect(calc(['10.1']).stars).toBe(1); // приоритет розыска 1, though the term is only 10 months
    expect(calc(['10.1', '10.3'], 'custody', 5).stars).toBe(5);
  });

  it('counts bail as 25 000 ₽ for every full year of the term (УК ст. 5.10)', () => {
    const per = formatRubles(25000);
    expect(calc(['10.3']).bail).toEqual({ category: `2 × ${per}`, amount: 50000 }); // 30 мес → 2 года
    expect(calc(['10.1']).bail).toEqual({ category: `0 × ${per}`, amount: 0 }); // 10 мес — меньше года
  });

  it('strikes the bail out where a charge brings a criminal record (УК ст. 5.10, 5.8 ч. 1; a player of Кутузовский)', () => {
    // «Запись о судимости» in the punishment.
    const robbery = calc(['10.6']).bail!;
    expect(robbery.amount).toBeGreaterThan(0);
    expect(robbery.denied).toEqual({ reason: 'ст. 10.6 влечёт судимость', basis: 'УК ст. 5.10, ст. 5.8 ч. 1' });
    // ★★★★ and more with no such words in the punishment (ст. 12.15.1) brings one too.
    expect(bringsRecord(charge('12.15.1').part, 4)).toBe(true);
    // Absorbed by a crime with no record, the one with a record still bars the bail.
    expect(calc(['10.3', '10.6']).bail?.denied?.reason).toContain('10.6');
    // A crime with no record keeps its bail.
    expect(calc(['10.3']).bail?.denied).toBeUndefined();
  });

  it('knows the Следственный комитет among the jurisdictions, and says nothing about a shared one', () => {
    expect(rules.jurisdictionWarnings['С']).toMatch(/СК|Следственного комитета/);
    // ст. 10.3 is Ф/Р: either service may take it, so there is nothing to warn about.
    const result = calculateDetention([charge('10.3')], { mode: 'custody', offender: 'citizen' }, rules);
    expect(result.criminal?.warnings).toContain(rules.scope!.label + ' — ' + rules.scope!.basis);
    expect(result.charge).toBe('ст. 10.3 УК');
  });
});
