import { type Context, HttpError, requireUuid, sha256 } from '../_shared/http.ts';

const FAILURES: Record<string, [number, string]> = {
  invalid: [404, 'INVITE_INVALID'],
  expired: [410, 'INVITE_EXPIRED'],
  rate_limited: [429, 'RATE_LIMITED'],
  removed: [403, 'REMOVED_FROM_TRIP'],
  name_taken: [409, 'NAME_TAKEN'],
  invalid_name: [400, 'INVALID_NAME'],
  trip_full: [409, 'TOO_MANY_MEMBERS'],
};

/** Previews an invitation or joins the trip it belongs to. */
export async function joinTrip({ userId, body, ipKey, rpc }: Context) {
  if (typeof body.token !== 'string' || body.token.length > 200) throw new HttpError(400, 'BAD_REQUEST');
  const args = { p_user: userId, p_ip_key: ipKey, p_token_hash: await sha256(body.token) };

  let result: Record<string, unknown>;
  if (body.action === 'preview') {
    result = await rpc('service_preview_invitation', args) as Record<string, unknown>;
  } else if (body.action === 'join') {
    result = await rpc('service_join_trip', {
      ...args,
      p_name: typeof body.name === 'string' ? body.name : null,
      p_member: body.memberId == null ? null : requireUuid(body.memberId),
    }) as Record<string, unknown>;
  } else {
    throw new HttpError(400, 'BAD_REQUEST');
  }

  if (result.status !== 'ok') {
    const [status, code] = FAILURES[result.status as string] ?? [500, 'SERVER_ERROR'];
    throw new HttpError(status, code);
  }
  return result;
}
