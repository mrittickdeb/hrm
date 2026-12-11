import type { TextStyle } from 'react-native';

/**
 * Sukhochaya HRMS — "Tactile Ledger" Design Tokens
 * Warm paper surfaces, 1px hairline borders, authoritative botanical emerald ink,
 * and strict tabular numerals for salaries, Employee IDs, and timestamps.
 */
export const Colors = {
  canvas: '#F6F5F0',
  surface: '#FFFFFF',
  surfaceSubtle: '#EFECE4',
  border: '#E4E1D8',
  borderStrong: '#CFCAC0',
  divider: '#ECEAE2',

  inkPrimary: '#15181E',
  inkSecondary: '#525866',
  inkMuted: '#868C98',
  inkInverse: '#FFFFFF',

  brandPrimary: '#0F5132',
  brandPressed: '#0A3622',
  brandSoft: '#E7F3EC',
  brandAccent: '#B45309',

  presentBg: '#E7F3EC',
  presentInk: '#0F5132',
  lateBg: '#FEF3C7',
  lateInk: '#92400E',
  absentBg: '#FEE2E2',
  absentInk: '#991B1B',
  leaveBg: '#E0F2FE',
  leaveInk: '#075985',
  neutralBg: '#EDEBE4',
  neutralInk: '#3F4450',
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const Radii = {
  badge: 6,
  control: 10,
  card: 12,
  sheet: 20,
} as const;

export const Typography: Record<
  'display' | 'h1' | 'h2' | 'h3' | 'body' | 'caption' | 'micro' | 'tabular',
  TextStyle
> = {
  display: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    color: Colors.inkPrimary,
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.4,
  },
  h1: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    color: Colors.inkPrimary,
    letterSpacing: -0.3,
  },
  h2: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '600',
    color: Colors.inkPrimary,
  },
  h3: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.inkPrimary,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.inkPrimary,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.inkSecondary,
  },
  micro: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: Colors.inkSecondary,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
};
