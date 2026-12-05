import { listPets, petState, playWithPet, renamePet, setActivePet } from '@mintora/core/assets/pets.js';
import { MAX_PET_LEVEL, MAX_PETS, PET_MAP } from '@mintora/core/content/pets.js';
import { countItem } from '@mintora/core/items/index.js';
import { useItem } from '@mintora/core/items/use.js';
import { alert, button, card, cid, modal, select, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter } from '../../lib/ui.js';

const PERK_ICONS = { xp: '✨', work: '💼', luck: '🍀' };

export async function petView(ctx) {
  const { t, f } = ctx;
  const pets = await listPets(null, ctx.userId);
  const active = pets.find((pet) => pet.active) ?? pets[0];
  if (!active) {
    return view(
      card({
        accent: 'social',
        icon: '🥚',
        title: t('assets:pets.title'),
        body: [t('assets:pets.none', { max: MAX_PETS })],
        rows: [
          [
            button({
              id: cid('shop', 'cat', ctx.userId, 'pet_egg'),
              label: t('assets:pets.buy_egg'),
              emoji: '🛒',
              style: 'primary',
            }),
          ],
        ],
      }),
    );
  }
  const definition = PET_MAP.get(active.petKey);
  const state = petState(active);
  const [food, treats] = [
    await countItem(null, ctx.userId, 'pet_food'),
    await countItem(null, ctx.userId, 'pet_treat'),
  ];
  const status = state.hungry ? `😿 ${t('assets:pets.hungry')}` : `😺 ${t('assets:pets.happy')}`;
  const others = pets.filter((pet) => pet.id !== active.id);
  const rows = [
    [
      button({
        id: ctx.id('feed', 'pet_food'),
        label: t('assets:pets.feed', { count: food }),
        emoji: '🦴',
        style: 'success',
        disabled: food < 1,
      }),
      button({
        id: ctx.id('feed', 'pet_treat'),
        label: t('assets:pets.treat', { count: treats }),
        emoji: '🍪',
        disabled: treats < 1,
      }),
      button({ id: ctx.id('play'), label: t('assets:pets.play'), emoji: '🎾' }),
      button({ id: ctx.id('rename', active.id), label: t('assets:pets.rename'), emoji: '✏️' }),
    ],
  ];
  if (pets.length > 1) {
    rows.push([
      select({
        id: ctx.id('switch'),
        placeholder: t('assets:pets.switch'),
        options: pets.map((pet) => ({
          label: `${pet.name} · ${t(`assets:pets.species.${pet.petKey}`)} · Lv ${pet.level}`.slice(0, 100),
          value: String(pet.id),
          emoji: PET_MAP.get(pet.petKey)?.emoji,
          default: pet.id === active.id,
        })),
      }),
    ]);
  }
  return view(
    card({
      accent: 'social',
      icon: definition?.emoji ?? '🐾',
      title: `${active.name} · ${t(`assets:pets.species.${active.petKey}`)}`,
      subtitle: `${t('common:level')} ${active.level}/${MAX_PET_LEVEL} · ${status}`,
      body: [
        active.level < MAX_PET_LEVEL
          ? `✨ ${f.bar(active.xp, state.xpNeeded, 10)} ${active.xp}/${state.xpNeeded}`
          : `✨ ${t('assets:pets.max_level')}`,
        `🍖 ${f.bar(state.hunger, 100, 10)} ${state.hunger}%\n💖 ${f.bar(state.happiness, 100, 10)} ${state.happiness}%`,
        `${PERK_ICONS[state.perk] ?? '🐾'} ${t(`assets:pets.perks.${state.perk}`, { value: f.pct(state.value, true) })}${state.hungry ? ` · ⚠️ ${t('assets:pets.inactive')}` : ''}`,
        others.length
          ? `-# ${others.map((pet) => `${PET_MAP.get(pet.petKey)?.emoji ?? '🐾'} ${pet.name} (Lv ${pet.level})`).join(' · ')}`
          : null,
        `-# ${t('assets:pets.hint', { max: MAX_PETS })}`,
      ],
      rows,
      footer: economyFooter(ctx),
    }),
  );
}

export default defineCommand({
  name: 'pet',
  module: 'pets',
  guards: { level: 8, feature: 'pets' },
  async run(ctx) {
    return ctx.reply(await petView(ctx));
  },
  components: {
    async feed(ctx) {
      await useItem({ userId: ctx.userId, itemKey: ctx.args[0], operationId: ctx.interaction.id });
      return ctx.update(await petView(ctx));
    },
    async play(ctx) {
      const result = await playWithPet({ userId: ctx.userId });
      await ctx.update(await petView(ctx));
      if (result.levelled)
        return ctx.followUp(
          view(alert('success', ctx.t('assets:pets.level_up', { level: result.level })), { ephemeral: true }),
        );
      return null;
    },
    async switch(ctx) {
      await setActivePet({ userId: ctx.userId, petId: ctx.values[0] });
      return ctx.update(await petView(ctx));
    },
    async rename(ctx) {
      return ctx.showModal(
        modal({
          id: ctx.id('name', ctx.args[0]),
          title: ctx.t('assets:pets.rename'),
          fields: [{ id: 'name', label: ctx.t('assets:pets.name_label'), min: 2, max: 24 }],
        }),
      );
    },
  },
  modals: {
    async name(ctx) {
      await renamePet({ userId: ctx.userId, petId: ctx.args[0], name: ctx.field('name') });
      return ctx.update(await petView(ctx));
    },
  },
});
