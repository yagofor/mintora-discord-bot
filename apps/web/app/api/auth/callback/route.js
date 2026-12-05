import { audit, createLogger, staff } from '@mintora/core';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { ensureInit } from '@/lib/init.js';
import { avatarUrl, discordUserFromCode, panelUrl, STATE_COOKIE } from '@/lib/oauth.js';
import { getSession } from '@/lib/session.js';

export const dynamic = 'force-dynamic';
const log = createLogger('panel-auth');

const fail = (reason) => {
  const response = NextResponse.redirect(panelUrl(`/login?error=${reason}`));
  response.cookies.delete({ name: STATE_COOKIE, path: '/api/auth' });
  return response;
};

/** OAuth2 callback: verifies the state, resolves the Discord user and requires a staff record. */
export async function GET(request) {
  const params = request.nextUrl.searchParams;
  const store = await cookies();
  const expected = store.get(STATE_COOKIE)?.value;
  if (params.get('error')) return fail('denied');
  if (!expected || params.get('state') !== expected || !params.get('code')) return fail('state');
  let user;
  try {
    user = await discordUserFromCode(params.get('code'));
  } catch (error) {
    log.warn({ err: error }, 'oauth exchange failed');
    return fail('oauth');
  }
  await ensureInit();
  const record = await staff.getStaff(user.id);
  if (!record) {
    await audit.audit(null, { actorId: user.id, action: 'panel.login_denied', source: 'panel' });
    return fail('not_staff');
  }
  const session = await getSession();
  session.userId = user.id;
  session.username = user.global_name || user.username;
  session.avatar = avatarUrl(user);
  session.loggedInAt = Date.now();
  await session.save();
  await audit.audit(null, {
    actorId: user.id,
    action: 'panel.login',
    after: { role: record.role },
    source: 'panel',
  });
  const response = NextResponse.redirect(panelUrl('/panel'));
  response.cookies.delete({ name: STATE_COOKIE, path: '/api/auth' });
  return response;
}
