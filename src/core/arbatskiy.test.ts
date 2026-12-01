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
const calc = (refs: (string | ChargeItem)[], mode: Mode = 'custody') => calculateCriminal(refs.map(ref => typeof ref === 'string' ? charge(ref) : ref), mode, rules);
describe('the current Арбатский calculator', () => {
  it('absorbs ordinary charges under article 69 part 2', () => {
    const result = calc(['158 ч2', '159 ч1']);
    expect(result.combine).toBe('absorption');
    expect(result.term).toBe(40);
    expect(result.items[1].absorbed).toBe(true);
    expect(result.explanation[0]).toContain('УК ст. 69 ч. 2');
  });
  it('sums terrorism charges and caps the total at 100 months', () => {
    const result = calc(['205','105 ч1','161 ч1']);
    expect(result).toMatchObject({combine:'sum',term:100,capped:true});
    expect(result.items.some(item=>item.absorbed)).toBe(false);
    expect(result.explanation.join(' ')).toContain('УК ст. 69 ч. 5');
  });
  it('reduces attempts and preparations before absorption under article 66', () => {
    expect(calc([charge('158 ч1','attempt')]).term).toBe(22);
    expect(calc([charge('158 ч1','preparation'),charge('159 ч1')]).term).toBe(30);
  });
  it('derives conditional bail from the original category and refuses three charges', () => {
    expect(calc([charge('158 ч1','attempt')]).bail).toMatchObject({category:'средней тяжести',amount:75000,conditional:rules.bail.conditions});
    expect(calc(['158 ч1','159 ч1','161 ч1']).bail?.denied).toBeDefined();
  });
  it('uses the maximum wanted level of the charges', () => {
    const result = calculateDetention([charge('158 ч2')],{mode:'custody',offender:'citizen'},rules);
    expect(result.stars).toMatchObject({ count: 4, months: 40, from: 'criminal' });
    expect(result.criminal?.term).toBe(40);
  });
  it('absorbs criminal fines and keeps the administrative total separate', () => {
    expect(calc(['158 ч1','159 ч2'],'fine').fineLimit).toEqual({min:undefined,max:90000});
    const article=koap.articles.find(a=>a.number==='24.1')!;
    const result=calculateDetention([charge('158 ч1'),{article,document:koap,part:article.parts.find(p=>p.punishment)!,stage:'done'}],{mode:'custody',offender:'citizen'},rules);
    expect(result.charge).toBe('ст. 158 ч. 1 УК; ст. 24.1 КоАП');
    expect(result.administrative?.fineTotal).toBeGreaterThan(0);
  });
});
