/**
 * Pets hatch from eggs and give their owner a passive bonus while they are
 * fed: `xp` (more XP), `work` (higher shift pay) or `luck` (better odds in
 * luck-based activities). The bonus grows with the pet's level.
 */
export const PETS = Object.freeze([
  { key: 'cat', egg: 'common', emoji: '🐱', perk: 'xp', value: 0.04, weight: 3 },
  { key: 'dog', egg: 'common', emoji: '🐶', perk: 'work', value: 0.04, weight: 3 },
  { key: 'rabbit', egg: 'common', emoji: '🐰', perk: 'luck', value: 0.03, weight: 2 },
  { key: 'hamster', egg: 'common', emoji: '🐹', perk: 'xp', value: 0.03, weight: 2 },
  { key: 'fox', egg: 'rare', emoji: '🦊', perk: 'work', value: 0.08, weight: 3 },
  { key: 'owl', egg: 'rare', emoji: '🦉', perk: 'xp', value: 0.08, weight: 3 },
  { key: 'panda', egg: 'rare', emoji: '🐼', perk: 'luck', value: 0.06, weight: 2 },
  { key: 'dragon', egg: 'legendary', emoji: '🐉', perk: 'work', value: 0.15, weight: 2 },
  { key: 'phoenix', egg: 'legendary', emoji: '🦅', perk: 'xp', value: 0.15, weight: 2 },
  { key: 'unicorn', egg: 'legendary', emoji: '🦄', perk: 'luck', value: 0.1, weight: 1 },
]);

export const PET_MAP = new Map(PETS.map((pet) => [pet.key, pet]));
export const MAX_PETS = 3;
export const MAX_PET_LEVEL = 20;
/** Hunger and happiness lost per hour. */
export const HUNGER_PER_HOUR = 4;
export const HAPPINESS_PER_HOUR = 2;
/** Below this hunger the pet is too hungry to help. */
export const HUNGRY_BELOW = 20;
export const PLAY_COOLDOWN_HOURS = 4;

export const petXpToNext = (level) => 60 + level * 40;
/** Effective perk value at a level (+5% of the base per level). */
export const perkValue = (pet, level) => Math.round(pet.value * (1 + 0.05 * (level - 1)) * 1000) / 1000;
