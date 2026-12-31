import { type Context, HttpError, requireUuid, sha256 } from '../_shared/http.ts';

/** 256 random bits, base64url. Only its SHA-256 hash is ever stored. */
export function generateToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Creates (replacing any existing link) or revokes a trip's invitation. */
export async function manageInvitation({ userId, body, rpc }: Context) {
  const tripId = requireUuid(body.tripId);

  if (body.action === 'revoke') {
    if (!(await rpc('service_revoke_invitation', { p_user: userId, p_trip: tripId }))) {
      throw new HttpError(403, 'FORBIDDEN');
    }
    return { revoked: true };
  }

  if (body.action === 'create') {
    const days = body.expiresInDays ?? null;
    if (days !== null && (!Number.isInteger(days) || (days as number) < 1 || (days as number) > 365)) {
      throw new HttpError(400, 'BAD_REQUEST');
    }
    const expiresAt = days === null ? null : new Date(Date.now() + (days as number) * 86_400_000).toISOString();
    const token = generateToken();
    const created = await rpc('service_create_invitation', {
      p_user: userId, p_trip: tripId, p_token_hash: await sha256(token), p_expires_at: expiresAt,
    });
    if (!created) throw new HttpError(403, 'FORBIDDEN');
    return { token, expiresAt };
  }

  throw new HttpError(400, 'BAD_REQUEST');
}
