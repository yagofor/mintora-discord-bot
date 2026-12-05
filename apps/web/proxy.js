import { NextResponse } from 'next/server';

const SESSION_COOKIE = 'mintora_panel';

/**
 * Cheap first gate: requests to the panel without a session cookie go to
 * the login page (API routes get a 401). The real check — a valid sealed
 * session that belongs to a staff member — happens server side in
 * `requireStaff()` for every page and action.
 */
export function proxy(request) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith('/api/'))
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const url = request.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/panel/:path*', '/api/live', '/api/export/:path*'],
};
