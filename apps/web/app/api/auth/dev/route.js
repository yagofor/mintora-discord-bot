import { getEnv } from '@mintora/config';
import { audit, staff } from '@mintora/core';
import { NextResponse } from 'next/server';
import { ensureInit } from '@/lib/init.js';
import { panelUrl } from '@/lib/oauth.js';
import { devLoginEnabled, getSession } from '@/lib/session.js';

export const dynamic = 'force-dynamic';

/**
 * Development-only login without OAuth (PANEL_DEV_LOGIN=true and
 * NODE_ENV !== production). Signs in as `?as=<id>` when that id is staff,
 * otherwise as the first OWNER_ID.
 */
export async function GET(request) {
  if (!devLoginEnabled()) return new NextResponse('Not found', { status: 404 });
  await ensureInit();
  const requested = request.nextUrl.searchParams.get('as');
  const userId = requested && (await staff.getStaff(requested)) ? requested : getEnv().OWNER_IDS[0];
  if (!userId) return NextResponse.redirect(panelUrl('/login?error=no_owner'));
  const session = await getSession();
  session.userId = userId;
  session.username = `dev:${userId}`;
  session.avatar = null;
  session.loggedInAt = Date.now();
  await session.save();
  await audit.audit(null, { actorId: userId, action: 'panel.dev_login', source: 'panel' });
  return NextResponse.redirect(panelUrl('/panel'));
}
