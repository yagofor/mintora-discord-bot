import { brand } from '@mintora/config';

/** Accent colours per module — every card uses one so screens are recognisable at a glance. */
export const COLORS = Object.freeze({
  brand: 0x3eb489,
  success: 0x22a374,
  danger: 0xe0384d,
  warning: 0xf0a020,
  info: 0x4a8ff0,
  neutral: 0x5b6475,
  economy: 0x2fbf8a,
  bank: 0x1fa5ad,
  work: 0xf08a2c,
  market: 0xf08a2c,
  casino: 0x8e5cf0,
  stocks: 0x3f8cf0,
  gold: 0xf2b230,
  shop: 0xff7a59,
  level: 0xf2b230,
  quest: 0x2fbf8a,
  crime: 0xd63a4f,
  social: 0xec5f9d,
  assets: 0x27b3cf,
  admin: 0x6b7a90,
  support: 0x6470f0,
  event: 0xf2604c,
  giveaway: 0xf2a33a,
  news: 0x4ea6f5,
});

export const accent = (key) => COLORS[key] ?? brand().color ?? COLORS.brand;
