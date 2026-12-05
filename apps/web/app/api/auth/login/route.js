import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { authorizeUrl, oauthConfigured, panelUrl, STATE_COOKIE } from '@/lib/oauth.js';

export const dynamic = 'force-dynamic';

/** Starts the Discord OAuth2 flow (identify scope only). */
export async function GET() {
  if (!oauthConfigured()) return NextResponse.redirect(panelUrl('/login?error=oauth_not_configured'));
  const state = randomBytes(24).toString('base64url');
  const response = NextResponse.redirect(authorizeUrl(state));
  response.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 600,
    path: '/api/auth',
  });
  return response;
}
