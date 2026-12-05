import { getItem, itemLabel } from '@mintora/core/items/index.js';
import { progressLines } from '../lib/ui.js';

/** Human readable description of an item-use effect. */
export function describeEffect(ctx, effect) {
  const { t, f } = ctx;
  const lines = [];
  switch (effect.kind) {
    case 'energy':
      lines.push(t('work:use.energy', { gained: effect.gained, energy: effect.energy }));
      break;
    case 'boost':
      lines.push(
        t('work:use.boost', {
          effect: t(`work:use.boosts.${effect.effect}`),
          multiplier: effect.multiplier,
          until: f.rel(new Date(effect.until)),
        }),
      );
      break;
    case 'freeze':
      lines.push(t('work:use.freeze', { total: effect.total }));
      break;
    case 'released':
      lines.push(t('work:use.released'));
      break;
    case 'protected':
      lines.push(t('work:use.protected', { until: f.rel(new Date(effect.until)) }));
      break;
    case 'energy_max':
      lines.push(t('work:use.energy_max', { max: effect.energyMax }));
      break;
    case 'crate':
      lines.push(t('assets:crates.opened'));
      for (const drop of effect.drops ?? []) {
        if (drop.coins) lines.push(`💰 ${f.money(BigInt(drop.coins))}`);
        if (drop.item)
          lines.push(
            `${itemLabel(getItem(drop.item), t, drop.qty)}${drop.rarity ? ` · ${t(`common:rarity.${drop.rarity}`)}` : ''}`,
          );
      }
      break;
    default:
      if (effect.message) lines.push(t(effect.message, effect.vars ?? {}));
  }
  lines.push(...progressLines(ctx, effect.xpResult));
  return lines.join('\n') || '✅';
}
