import { NextResponse } from 'next/server';
import { panelUrl } from '@/lib/oauth.js';
import { getSession } from '@/lib/session.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getSession();
  session.destroy();
  return NextResponse.redirect(panelUrl('/login?signed_out=1'));
}

export const POST = GET;
