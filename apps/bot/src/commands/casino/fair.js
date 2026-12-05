import { ValidationError } from '@mintora/core';
import { publicSeeds, rotateSeeds, sha256 } from '@mintora/core/casino/fair.js';
import { replayRound, VERIFIABLE_GAMES } from '@mintora/core/casino/verify.js';
import { alert, modal, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { fairView, verifyView } from './views.js';

/** Context whose custom ids belong to the `/fair` command (used from the casino lobby too). */
const asFair = (ctx) =>
  ctx.module.prefix === 'fair'
    ? ctx
    : Object.create(ctx, { module: { value: { ...ctx.module, prefix: 'fair' } } });

export async function fairPayload(ctx) {
  return fairView(asFair(ctx), await publicSeeds(null, ctx.userId));
}

export default defineCommand({
  name: 'fair',
  module: 'fair',
  guards: { economy: false, feature: 'casino' },
  async run(ctx) {
    return ctx.reply(await fairPayload(ctx));
  },
  components: {
    async rotate(ctx) {
      await rotateSeeds(null, ctx.userId);
      await ctx.update(await fairPayload(ctx));
      return ctx.followUp(view(alert('success', ctx.t('casino:fair.rotated')), { ephemeral: true }));
    },
    async client(ctx) {
      return ctx.showModal(
        modal({
          id: ctx.id('clientq'),
          title: ctx.t('casino:fair.set_client'),
          fields: [
            {
              id: 'seed',
              label: ctx.t('casino:fair.client_seed'),
              placeholder: 'my-lucky-seed',
              min: 1,
              max: 32,
            },
          ],
        }),
      );
    },
    async verify(ctx) {
      const seeds = await publicSeeds(null, ctx.userId);
      return ctx.showModal(
        modal({
          id: ctx.id('verifyq'),
          title: ctx.t('casino:fair.verify'),
          fields: [
            {
              type: 'select',
              id: 'game',
              label: ctx.t('casino:fair.game'),
              options: VERIFIABLE_GAMES.map((game) => ({
                label: ctx.t(`casino:games.${game}`),
                value: game,
              })),
            },
            {
              id: 'server',
              label: ctx.t('casino:fair.server_seed'),
              value: seeds.previousServerSeed ?? undefined,
              min: 16,
              max: 128,
            },
            {
              id: 'client',
              label: ctx.t('casino:fair.client_seed'),
              value: seeds.previousClientSeed ?? undefined,
              min: 1,
              max: 64,
            },
            { id: 'nonce', label: ctx.t('casino:fair.nonce'), placeholder: '0', min: 1, max: 9 },
          ],
        }),
      );
    },
  },
  modals: {
    async clientq(ctx) {
      const seed = String(ctx.field('seed') ?? '').trim();
      if (!/^[\w-]{1,32}$/.test(seed)) throw new ValidationError('casino:fair.invalid_client');
      await rotateSeeds(null, ctx.userId, seed);
      await ctx.update(await fairPayload(ctx));
      return ctx.followUp(view(alert('success', ctx.t('casino:fair.rotated')), { ephemeral: true }));
    },
    async verifyq(ctx) {
      const [game] = ctx.fieldSelect('game');
      const serverSeed = String(ctx.field('server') ?? '').trim();
      const clientSeed = String(ctx.field('client') ?? '').trim();
      const nonce = Number.parseInt(String(ctx.field('nonce') ?? ''), 10);
      if (!VERIFIABLE_GAMES.includes(game) || !serverSeed || !clientSeed || !(nonce >= 0))
        throw new ValidationError('errors:invalid_input');
      const seeds = await publicSeeds(null, ctx.userId);
      const outcome = replayRound(game, { serverSeed, clientSeed, nonce });
      const valid = seeds.previousServerSeedHash ? sha256(serverSeed) === seeds.previousServerSeedHash : null;
      return ctx.reply(verifyView(ctx, { game, valid, outcome, nonce, hash: sha256(serverSeed) }));
    },
  },
});
