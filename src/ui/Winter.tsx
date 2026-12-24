import { useEffect, useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import './winter.css';

export type WinterOptions = { enabled: boolean; snow: boolean; lights: boolean };
const key = 'overlay.winter';
const day = 86400000;
export function winterDate(now: number) {
  const moscow = new Date(now + 3 * 3600000);
  const month = moscow.getUTCMonth();
  const date = moscow.getUTCDate();
  const year = moscow.getUTCFullYear();
  const days = 31 - date;
  const suffix = days % 10 === 1 && days !== 11 ? 'день' : [2,3,4].includes(days % 10) && ![12,13,14].includes(days) ? 'дня' : 'дней';
  return {
    active: month === 11 || (month === 0 && date <= 14),
    label: month === 11 && !days ? 'Сегодня новогодняя ночь' : month === 11 ? 'До Нового года  ' + days + ' ' + suffix : month === 0 ? 'С Новым ' + year + ' годом!' : 'Зимняя Москва',
    remaining: day - moscow.getTime() % day,
  };
}

export function useWinter() {
  const platform = usePlatform();
  const [calendar, setCalendar] = useState(() => winterDate(Date.now()));
  const [saved, setSaved] = useState<Partial<WinterOptions>>();
  useEffect(() => {
    let live = true;
    void platform.readSetting<Partial<WinterOptions>>(key).then(value => {
      if (live && value) setSaved(previous => previous ?? value);
    });
    return () => { live = false; };
  }, [platform]);
  useEffect(() => {
    const refresh = () => setCalendar(winterDate(Date.now()));
    const timer = window.setTimeout(refresh, calendar.remaining + 50);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [calendar]);
  const options = { enabled: calendar.active, snow: true, lights: true, ...saved };
  function change(next: WinterOptions) {
    const value = next.enabled === calendar.active ? { snow: next.snow, lights: next.lights } : next;
    setSaved(value);
    void platform.writeSetting(key, value);
  }
  return {options, change, label: calendar.label};
}

export function WinterDecor({snow, lights}: WinterOptions) {
  return <div aria-hidden="true" className="winter">
    <div className="winter__sky" />
    {snow && <div className="winter__snow" />}
    <div className={lights ? 'winter__wire winter__wire--lit' : 'winter__wire'}>
      {Array.from({ length: 10 }, (_,i) => <span key={i}><i/><i/><i/><i/></span>)}
    </div>
    <div className="winter__sprig" /><div className="winter__sprig winter__sprig--right" />
  </div>;
}
