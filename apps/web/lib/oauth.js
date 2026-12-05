import { getEnv } from '@mintora/config';

export const STATE_COOKIE = 'mintora_oauth_state';
const API = 'https://discord.com/api/v10';

/** Absolute panel URL for a path (redirect URIs must match the Discord app settings). */
export const panelUrl = (path) => new URL(path, getEnv().PANEL_URL).toString();

export const redirectUri = () => panelUrl('/api/auth/callback');

export const oauthConfigured = () => Boolean(getEnv().DISCORD_CLIENT_ID && getEnv().DISCORD_CLIENT_SECRET);

export function authorizeUrl(state) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: getEnv().DISCORD_CLIENT_ID,
    scope: 'identify',
    state,
    redirect_uri: redirectUri(),
    prompt: 'none',
  });
  return `https://discord.com/oauth2/authorize?${params}`;
}

/** Exchanges the authorization code and returns the Discord user. */
export async function discordUserFromCode(code) {
  const env = getEnv();
  const tokenResponse = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(),
    }),
    cache: 'no-store',
  });
  if (!tokenResponse.ok) throw new Error(`Discord token exchange failed (${tokenResponse.status})`);
  const token = await tokenResponse.json();
  const userResponse = await fetch(`${API}/users/@me`, {
    headers: { Authorization: `Bearer ${token.access_token}` },
    cache: 'no-store',
  });
  if (!userResponse.ok) throw new Error(`Discord user lookup failed (${userResponse.status})`);
  const user = await userResponse.json();
  // The access token is only needed once: revoke it so nothing long-lived is kept.
  fetch(`${API}/oauth2/token/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      token: token.access_token,
    }),
  }).catch(() => {});
  return user;
}

export function avatarUrl(user) {
  if (!user?.avatar) return null;
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`;
}
