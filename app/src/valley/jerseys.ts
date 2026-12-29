import { t } from '../i18n';
import type { Clothing } from './cyclist';

/** Jerseys to choose from in Settings. Plain colors with their band: none copies a team's. */
export const JERSEYS = {
  olive: {
    get name() {
      return t('valley.jerseyOlive');
    },
    clothing: {},
  },
  red: {
    get name() {
      return t('valley.jerseyRed');
    },
    clothing: { jersey: 0xa82a22, dark: 0x4f1310, cream: 0xf0ece2, onFrame: 0x1c1d20 },
  },
  blue: {
    get name() {
      return t('valley.jerseyBlue');
    },
    clothing: { jersey: 0x1f5fa8, dark: 0x0f2f57, cream: 0xf2c33a, onFrame: 0x8d9296 },
  },
  white: {
    get name() {
      return t('valley.jerseyWhite');
    },
    clothing: { jersey: 0xe2e1da, dark: 0x2a2d30, cream: 0xb23327, onFrame: 0x9c2a20 },
  },
  black: {
    get name() {
      return t('valley.jerseyBlack');
    },
    clothing: { jersey: 0x24272a, dark: 0x121415, cream: 0xd8703a, onFrame: 0x3a3f42 },
  },
} as const satisfies Record<string, { name: string; clothing: Clothing }>;
export type Jersey = keyof typeof JERSEYS;
export const readJersey = (bounds: Pick<Storage, 'getItem'> = localStorage): Jersey => {
  const k = bounds.getItem('jersey') ?? '';
  return Object.hasOwn(JERSEYS, k) ? (k as Jersey) : 'olive';
};
