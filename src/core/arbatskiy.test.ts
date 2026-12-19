// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ARBATSKIY_PACK } from '../data/bundled';
import { calculateCriminal, type ChargeItem, type Mode, type Stage } from './calculator';
import { calculateDetention } from './detention';
const rules = ARBATSKIY_PACK.calculator!;
const uk = ARBATSKIY_PACK.documents.find(d => d.id === 'uk')!;
const koap = ARBATSKIY_PACK.documents.find(d => d.id === 'koap')!;
function charge(ref: string, stage: Stage = 'done'): ChargeItem {
  const [number, partRef] = ref.split(' ');
  const article = uk.articles.find(a => a.number === number)!;
  const part = partRef ? article.parts.find(p => p.number === partRef.replace('ч', ''))! : article.parts.find(p => p.punishment)!;
  return { article, document: uk, part, stage };
}
const calc = (refs: (string | ChargeItem)[], mode: Mode = 'custody', priority?: number) =>
  calculateCriminal(refs.map(ref => typeof ref === 'string' ? charge(ref) : ref), mode, rules, priority);
describe('the current Арбатский calculator', () => {
  it('adds ordinary charges under article 38 and caps the total at 50 months', () => {
    const result = calc(['158 ч2', '159 ч1']);
    expect(result).toMatchObject({ combine: 'sum', term: 50, capped: true });
    expect(result.items.map(item => item.absorbed)).toEqual([false, false]);
    expect(result.explanation.join(' ')).toContain('УК ст. 38 ч. 3');
  });
  it('allows up to 100 months for an insult committed during the detention itself', () => {
    expect(calc(['105 ч1', '161 ч1', '319']).term).toBe(50);
    const insult = { ...charge('319'), duringProcedure: true };
    const result = calc(['105 ч1', '161 ч1', insult]);
    expect(result).toMatchObject({ combine: 'sum', term: 100, capped: true });
    expect(result.explanation.join(' ')).toContain('непосредственно в ходе задержания');
    expect(calc(['105 ч1', insult])).toMatchObject({ term: 80, capped: false });
  });
  it('reduces attempts and preparations before addition under article 42', () => {
    expect(calc([charge('158 ч1','attempt')]).term).toBe(22);
    expect(calc([charge('158 ч1','preparation'), charge('159 ч1')]).term).toBe(45);
  });
  it('sets conditional bail by the selected priority and checks convictions under article 47', () => {
    expect(calc([charge('158 ч1','attempt')], 'custody', 3).bail).toMatchObject({
      category: 'приоритет розыска 3', amount: 75000, conditional: rules.bail.conditions,
    });
    expect(calc([charge('158 ч2','attempt')]).bail?.denied?.basis).toContain('УК ст. 47 ч. 3');
    expect(calc(['158 ч1', '159 ч1']).bail?.denied?.basis).toContain('УК ст. 47 ч. 3');
    expect(calc(['167 ч1', '119', '171']).bail?.denied?.basis).toContain('УК ст. 47 ч. 3');
    expect(calc(['158 ч1', '167 ч1']).bail?.denied).toBeUndefined();
  });
  it('uses the manually selected wanted priority', () => {
    const result = calculateDetention([charge('158 ч2')], { mode: 'custody', offender: 'citizen', priority: 4 }, rules);
    expect(result.stars).toMatchObject({ count: 4, months: 40, from: 'criminal' });
    expect(result.criminal?.term).toBe(40);
  });
  it('adds criminal fines and keeps the administrative total separate', () => {
    expect(calc(['158 ч1', '159 ч1'], 'fine').fineLimit).toEqual({ min: undefined, max: 110000 });
    const article=koap.articles.find(a=>a.number==='24.1')!;
    const result=calculateDetention([charge('158 ч1'),{article,document:koap,part:article.parts.find(p=>p.punishment)!,stage:'done'}],{mode:'custody',offender:'citizen'},rules);
    expect(result.charge).toBe('ст. 158 ч. 1 УК; ст. 24.1 КоАП');
    expect(result.administrative?.fineTotal).toBeGreaterThan(0);
  });
});
