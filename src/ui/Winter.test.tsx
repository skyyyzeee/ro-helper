import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { renderApp } from '../test/renderApp';
import { selectSettingsSection } from '../test/settings';
import { winterDate } from './Winter';

it('uses Moscow midnight for the countdown and ends the season after January 14', () => {
  const at = (iso: string) => winterDate(Date.parse(iso));
  expect(at('2026-11-30T20:59:59Z').active).toBe(false);
  expect(at('2026-11-30T21:00:00Z').active).toBe(true);
  expect(at('2026-12-24T11:00:00Z').label).toContain('7 дней');
  expect(at('2026-12-31T20:59:59Z').remaining).toBe(1000);
  expect(at('2026-12-31T21:00:00Z').label).toContain('2027');
  expect(at('2027-01-14T20:59:59Z').active).toBe(true);
  expect(at('2027-01-14T21:00:00Z').active).toBe(false);
});

it('switches snow and lights independently without changing the saved glass', async () => {
  const { user, platform } = await renderApp({ settings: {
    'overlay.opacity': 0.41, 'overlay.winter': { enabled: true, snow: true, lights: true },
  } });
  await user.click(screen.getByRole('button', { name: 'Настройки' }));
  await selectSettingsSection(user, 'Внешний вид');
  const toggle = (name: string) => user.click(screen.getByRole('switch', { name }));
  expect(document.querySelector('.winter__snow')).toBeTruthy();
  await toggle('Падающий снег');
  expect(document.querySelector('.winter__snow')).toBeNull();
  expect(document.querySelector('.winter__wire--lit')).toBeTruthy();
  await toggle('Мерцание гирлянды');
  expect(document.querySelector('.winter__wire--lit')).toBeNull();
  expect(document.querySelector('.winter__wire')).toBeTruthy();
  await toggle('Новогоднее оформление');
  expect(document.querySelector('.winter')).toBeNull();
  expect(document.querySelector('.winter-count')).toBeNull();
  expect(platform.settings.get('overlay.opacity')).toBe(0.41);
  expect(platform.settings.get('overlay.winter')).toMatchObject({ snow: false, lights: false });
  await toggle('Новогоднее оформление');
  expect(document.querySelector('.winter')).toBeTruthy();
  expect(document.querySelector('.winter__snow')).toBeNull();
  expect(document.querySelector('.winter__wire--lit')).toBeNull();
});
