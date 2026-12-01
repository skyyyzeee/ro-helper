// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { calculateCriminal, type ChargeItem } from './calculator';
import { calculateAdministrative } from './administrative';
import type { CalculatorRules, LawDocument } from './model';

const document: LawDocument = { id: 'uk', short: 'УК', title: 'УК', aliases: [], kind: 'penal-code', category: 'codes', chapters: [], articles: [], source: { thread: 1, url: 'https://forum.russia.online/threads/1/', posted: '2026-12-01', lastEdited: '2026-12-01', snapshotAt: '2026-12-01' } };
const charge = (number: string, months: number, duringProcedure = false): ChargeItem => {
  const part = { text: 'Норма', points: [], punishment: { alternatives: [{ kind: 'imprisonment' as const, months }], additional: [] } };
  return { article: { id: 'uk-'+number, number, title: 'Норма', parts: [part], notes: [] }, document, part, stage: 'done', duringProcedure };
};
const rules: CalculatorRules = {
  criminalCode: 'uk', combine: { kind: 'absorption', basis: '5.2' },
  stackOnce: { article: '17.3', condition: 'during-procedure', outsideCap: true, basis: '5.2 ч.4/5' },
  stages: { attempt: { factor: .75, label: 'покушение', basis: '5.2.1' }, preparation: { factor: .5, label: 'приготовление', basis: '5.2.1' } },
  maxTotalMonths: { value: 60, basis: '5.2' }, categories: { basis: '5.8', list: [{ name: 'small', label: 'небольшой тяжести', maxMonths: 30 }, { name: 'grave', label: 'тяжкое' }] },
  bail: { by: 'category', basis: '5.10', amounts: { small: 50000 }, excludedArticles: ['11.8.1'] }, jurisdictionWarnings: {},
  administrative: { code: 'koap', sum: { basis: '4.4' }, fine: { min: 0, max: {}, basis: '3.4' }, arrest: { maxDays: 10, maxTotalDays: 10, basis: '3.5' } },
};

describe('December statutory calculator limits', () => {
  it('only adds procedural insult when confirmed, once and after the ordinary cap', () => {
    expect(calculateCriminal([charge('1',80),charge('17.3',30)],'custody',rules).term).toBe(60);
    expect(calculateCriminal([charge('1',80),charge('17.3',30,true)],'custody',rules).term).toBe(90);
    expect(calculateCriminal([charge('17.3',30,true)],'custody',rules).term).toBe(30);
  });
  it('denies bail for an excluded charge even when absorbed', () => {
    const result=calculateCriminal([charge('1',30),charge('11.8.1',10)],'custody',rules);
    expect(result.bail?.denied?.reason).toContain('11.8.1');
  });
  it('uses the most serious crime before attempt reduction to decide bail', () => {
    const attempt={...charge('1',40),stage:'preparation' as const};
    expect(calculateCriminal([attempt,charge('2',30)],'custody',rules).bail?.amount).toBeNull();
  });
  it('calculates variable criminal fines from the entered base and statutory bounds', () => {
    const c=charge('291',40);c.part.punishment={alternatives:[{kind:'fine-multiple',base:'bribe',multiplier:3,min:80000,max:250000},{kind:'imprisonment',months:40}],additional:[]};
    expect(calculateCriminal([{...c,fineBase:10000}],'fine',rules).fineLimit).toEqual({min:80000,max:80000});
    expect(calculateCriminal([{...c,fineBase:100000}],'fine',rules).fineLimit).toEqual({min:250000,max:250000});
    expect(calculateCriminal([c],'fine',rules).mode).toBe('custody');
  });
  it('caps the aggregate administrative arrest without silently rewriting a fixed sanction', () => {
    const c=charge('7.1',0);c.part.punishment={alternatives:[{kind:'arrest',max:10}],additional:[]};
    const result=calculateAdministrative([{...c,choice:'arrest' as const},{...c,choice:'arrest' as const}],'citizen',rules.administrative);
    expect(result.arrestDays).toBe(10);
    c.part.punishment={alternatives:[{kind:'arrest',min:15,max:15}],additional:[]};
    const fixed=calculateAdministrative([{...c,choice:'arrest' as const}],'citizen',rules.administrative);
    expect(fixed.items[0].arrest?.days).toBe(15);
    expect(fixed.outOfLimits).toHaveLength(1);
  });
});
