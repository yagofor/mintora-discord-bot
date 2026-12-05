import { getEnv } from '@mintora/config';
import { staff } from '@mintora/core';
import { getIronSession } from 'iron-session';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ensureInit } from './init.js';

export const SESSION_COOKIE = 'mintora_panel';
const DEV_SECRET = 'mintora-development-only-session-secret-change-me';

export function sessionOptions() {
  const secret = getEnv().PANEL_SESSION_SECRET || (process.env.NODE_ENV !== 'production' ? DEV_SECRET : '');
  if (secret.length < 32) throw new Error('PANEL_SESSION_SECRET must be set (at least 32 characters)');
  return {
    password: secret,
    cookieName: SESSION_COOKIE,
    cookieOptions: {
      secure: process.env.NODE_ENV === 'production',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 12 * 3_600,
    },
  };
}

export async function getSession() {
  return getIronSession(await cookies(), sessionOptions());
}

export const devLoginEnabled = () => getEnv().PANEL_DEV_LOGIN && process.env.NODE_ENV !== 'production';

/** Current staff member or null. */
export async function currentStaff() {
  await ensureInit();
  const session = await getSession();
  if (!session.userId) return null;
  const record = await staff.getStaff(session.userId);
  if (!record) return null;
  return {
    userId: session.userId,
    username: session.username ?? session.userId,
    avatar: session.avatar ?? null,
    role: record.role,
    permissions: staff.permissionsOf(record),
  };
}

export const can = (member, permission) =>
  Boolean(member && (member.permissions.includes('*') || member.permissions.includes(permission)));

/** Page / action guard: redirects to the login page or the dashboard. */
export async function requireStaff(permission) {
  const member = await currentStaff();
  if (!member) redirect('/login');
  if (permission && !can(member, permission)) redirect(`/panel?denied=${encodeURIComponent(permission)}`);
  return member;
}

/** Guard for pages available with any of several permissions. */
export async function requireAnyStaff(permissions) {
  const member = await requireStaff();
  if (!permissions.some((permission) => can(member, permission)))
    redirect(`/panel?denied=${encodeURIComponent(permissions.join(' | '))}`);
  return member;
}
