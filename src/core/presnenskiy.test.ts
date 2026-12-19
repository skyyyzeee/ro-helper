// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PRESNENSKIY_PACK } from '../data/bundled';
import { calculateAdministrative } from './administrative';
import { calculateCriminal } from './calculator';

const rules = PRESNENSKIY_PACK.calculator!;

function charge(id: string, number: string, index = 0) {
  const document = PRESNENSKIY_PACK.documents.find((d) => d.id === id)!;
  const article = document.articles.find((a) => a.number === number)!;
  return { document, article, part: article.parts[index], stage: 'done' as const };
}

describe('Пресненский calculator', () => {
  it('uses a twelve-month year for the term, wanted level and bail category', () => {
    const theft = charge('uk', '87');
    expect(calculateCriminal([theft], 'custody', rules)).toMatchObject({
      term: 36, stars: 3, starsMonths: 36, bail: { amount: 75000 },
    });
    expect(calculateCriminal([charge('uk', '87', 1)], 'custody', rules)).toMatchObject({
      term: 48, stars: 4, bail: { amount: null },
    });
    const insult = charge('uk', '159');
    expect(calculateCriminal([theft, insult, insult], 'custody', rules)).toMatchObject({
      term: 72, stars: 5, starsMonths: 60,
    });
  });

  it('counts both inline administrative sanctions and bail per unserved day', () => {
    const result = calculateAdministrative([
      { ...charge('koap', '6.2'), choice: 'arrest' as const, days: 7 },
      { ...charge('koap', '8.1'), choice: 'fine' as const },
    ], 'citizen', rules.administrative);
    expect(result).toMatchObject({ fineTotal: 10000, arrestDays: 7, bail: { amount: 28000 } });
  });

  it('keeps the traffic enforcement restriction alongside the КоАП fine', () => {
    expect(charge('pdd', '15.16').part.text).toContain('Исключительно сотрудники УГИБДД');
    const result = calculateAdministrative([charge('koap', '9.1')], 'citizen', rules.administrative);
    expect(result.fineTotal).toBe(7000);
  });
});
