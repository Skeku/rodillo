/** Interface texts. The language is the device's: Spanish if it is set to Spanish, English for everything else. */
import { metrics } from './strings/metrics';
import { route } from './strings/route';
import { screens } from './strings/screens';
import { trainer } from './strings/trainer';
import { valley } from './strings/valley';
import { widgets } from './strings/widgets';
import { workout } from './strings/workout';

export type Lang = 'en' | 'es';
export type Params = Record<string, string | number>;
type Area = { en: Record<string, string>; es: Record<string, string> };

const AREAS = { metrics, route, screens, trainer, valley, widgets, workout };
type Areas = typeof AREAS;
/** `area.key`, checked by the compiler. A plural pair is written `key_one` and `key_other`, and is asked for with `tn('area.key', n)`. */
export type Key = { [A in keyof Areas & string]: `${A}.${keyof Areas[A]['en'] & string}` }[keyof Areas & string];
type Plural = { [K in Key]: K extends `${infer P}_other` ? P : never }[Key];

export const detect = (languages: readonly string[]): Lang => (languages[0]?.toLowerCase().startsWith('es') ? 'es' : 'en');
let current: Lang = detect(typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]));
export const lang = (): Lang => current;
/** For the tests and for the start of the app: it does not repaint what is already on screen. */
export function setLang(l: Lang): void {
  current = l;
  if (typeof document !== 'undefined') document.documentElement.lang = l;
}
/** For `Intl` and `toLocaleString`: the region of the device (12/24 h clock, order of the date), if it speaks the current language. */
export const locale = (): string =>
  (typeof navigator === 'undefined' ? [] : (navigator.languages ?? [])).find((l) => l.toLowerCase().startsWith(`${current}-`)) ??
  (current === 'es' ? 'es-ES' : 'en-GB');

const find = (key: string): string => {
  const dot = key.indexOf('.');
  const area = (AREAS as Record<string, Area>)[key.slice(0, dot)];
  const text = area?.[current][key.slice(dot + 1)];
  if (text === undefined) throw new Error(`Missing text: ${key}`);
  return text;
};
/** The text for `key`, with each `{name}` replaced. Plain text: escape it yourself if it goes into HTML and carries data from outside. */
export const t = (key: Key, params?: Params): string =>
  find(key).replace(/\{(\w+)\}/g, (all, name: string) => String(params?.[name] ?? all));
export const tn = (key: Plural, n: number, params?: Params): string =>
  t(`${key}_${n === 1 ? 'one' : 'other'}` as Key, { n: num(n), ...params });

/** A number as it is written in the current language, with a fixed count of decimals. */
export const num = (v: number, decimals = 0): string =>
  v.toLocaleString(locale(), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: v >= 10000 || current === 'en',
  });
