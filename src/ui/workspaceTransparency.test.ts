import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/ui/app.css', 'utf8');
const tokens = readFileSync('src/ui/tokens.css', 'utf8');

describe('workspace transparency', () => {
  it('lets the glass show through each full-height panel', () => {
    for (const selector of ['.rail', '.search-workspace__reader', '.document-workspace__reading', '.drawer.documents-catalog', '.shell > .calc']) {
      const blocks = css.split('}').filter(block => block.split('{')[0].trim().endsWith(selector));
      expect(blocks.length).toBeGreaterThan(0);
      for (const block of blocks) expect(block).not.toMatch(/background:\s*rgb\(var\(--night-\d\)\)/);
    }
    expect(css).toContain('.overlay__main:has(> .documents-catalog) > :not(.documents-catalog)');
  });

  it('keeps the top of the slider responsive in every theme', () => {
    const backgrounds = [...tokens.matchAll(/--glass-bg: (.*);/g)];
    expect(backgrounds).toHaveLength(4);
    for (const [, value] of backgrounds) {
      expect(value).toContain('var(--glass-alpha)');
      expect(value).not.toMatch(/calc\(var\(--glass-alpha\) \+ [\d.]+\)\)/);
    }
  });
});
