import { sessions } from '@mintora/core';
import { joinHeist, startHeist } from '@mintora/core/crime/index.js';
import { heistView } from '../commands/crime/crime.js';
import { defineComponents } from '../framework/define.js';

/** Public heist lobby buttons (anyone can join, only the leader starts). */
export default defineComponents({
  prefix: 'heist',
  module: 'heist',
  guards: { level: 30, notJailed: true },
  components: {
    async join(ctx) {
      const [sessionId, role] = ctx.args;
      const session = await joinHeist({ sessionId, userId: ctx.userId, role });
      return ctx.update(heistView(ctx, session));
    },
    async go(ctx) {
      const [sessionId] = ctx.args;
      await startHeist({ sessionId, userId: ctx.userId });
      const session = await sessions.getSession(null, sessionId);
      return ctx.update(heistView(ctx, session, { ended: true }));
    },
  },
});
