// A small stand-in for the Supabase HTTP and Realtime APIs on top of the test
// Postgres. It implements only what this app calls. The migrations, RLS and
// Edge Function handlers behind it are the real ones; Supabase's own Auth,
// PostgREST and Realtime are not, so it is for development and testing only.
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import pg from 'pg';
import { WebSocketServer } from 'ws';
import { createHandler } from '../../supabase/functions/_shared/http.ts';
import { cleanPhotos } from '../../supabase/functions/clean-photos/action.ts';
import { joinTrip } from '../../supabase/functions/join-trip/action.ts';
import { manageInvitation } from '../../supabase/functions/manage-invitation/action.ts';

const SECRET = randomUUID();
const b64 = (value) => Buffer.from(value).toString('base64url');
const sign = (text) => createHmac('sha256', SECRET).update(text).digest('base64url');
function issue(id) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify({ sub: id, role: 'authenticated', is_anonymous: true, iat: now, exp: now + 3600 }))}`;
  const user = { id, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  return { access_token: `${body}.${sign(body)}`, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: `r-${id}`, user };
}
function verify(token = '') {
  const [head, body, signature] = token.split('.');
  if (!signature || sign(`${head}.${body}`) !== signature) return null;
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  return claims.exp > Date.now() / 1000 ? claims.sub : null;
}

export async function startBackend(db, port) {
  const files = new Map(); // stored photos: path → bytes
  async function removeFiles(paths) {
    paths.forEach((path) => files.delete(path));
    await db.admin("delete from storage.objects where bucket_id = 'trip-photos' and name = any($1)", [paths]);
  }
  const deps = { removeFiles, getUserId: async (t) => verify(t), rpc: (fn, args) => db.rpc('service_role', null, fn, args), ipSecret: SECRET, allowedOrigins: [] };
  const functions = { 'join-trip': createHandler(deps, joinTrip), 'manage-invitation': createHandler(deps, manageInvitation), 'clean-photos': createHandler(deps, cleanPhotos) };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

  /** Upload, download and signed links, allowed or refused by the real storage policies. */
  async function storage(request, url, bytes, role, user) {
    const path = decodeURIComponent(url.pathname.replace(/^\/storage\/v1\/object\/(sign\/|authenticated\/)?trip-photos\/?/, ''));
    const visible = (name) => db.as(role, user, (q) => q("select 1 from storage.objects where bucket_id = 'trip-photos' and name = $1", [name])).then((rows) => rows.length > 0);
    if (request.method === 'GET') {
      const allowed = url.pathname.includes('/object/sign/') ? url.searchParams.get('token') === sign(path) : await visible(path);
      return allowed && files.has(path) ? [200, files.get(path)] : [400, { statusCode: '404', error: 'not_found', message: 'Object not found' }];
    }
    if (url.pathname.includes('/object/sign/')) {
      const { paths } = JSON.parse(bytes);
      return [200, await Promise.all(paths.map(async (name) => ((await visible(name)) ? { path: name, error: null, signedURL: `/object/sign/trip-photos/${name}?token=${sign(name)}` } : { path: name, error: 'Either the object does not exist or you do not have access to it', signedURL: null })))];
    }
    const form = await new Request(url, { method: 'POST', body: bytes, headers: { 'content-type': request.headers['content-type'] } }).formData();
    const file = [...form.values()].find((v) => typeof v !== 'string');
    if (file.type !== 'image/jpeg' || file.size > 3145728) return [400, { statusCode: '415', error: 'invalid', message: 'mime type or size not supported' }];
    await db.as(role, user, (q) => q("insert into storage.objects (bucket_id, name) values ('trip-photos', $1)", [path]));
    files.set(path, Buffer.from(await file.arrayBuffer()));
    return [200, { Id: randomUUID(), Key: `trip-photos/${path}` }];
  }

  async function handle(request, url, bytes) {
    const token = /^Bearer (.+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const user = verify(token);
    const role = user ? 'authenticated' : 'anon';
    if (url.pathname.startsWith('/storage/v1/object/')) return storage(request, url, bytes, role, user);
    const bodyText = bytes.toString();
    const body = bodyText ? JSON.parse(bodyText) : {};
    if (url.pathname === '/auth/v1/signup') return [200, issue(await db.createUser())];
    if (url.pathname === '/auth/v1/token') {
      const id = String(body.refresh_token).slice(2);
      const known = await db.admin('select 1 from auth.users where id::text = $1', [id]);
      return known.length ? [200, issue(id)] : [400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }];
    }
    if (url.pathname === '/auth/v1/user') return user ? [200, issue(user).user] : [401, { message: 'invalid JWT' }];
    const fn = /^\/functions\/v1\/([\w-]+)$/.exec(url.pathname)?.[1];
    if (functions[fn]) {
      const response = await functions[fn](new Request(url, { method: request.method, body: bodyText, headers: { 'content-type': 'application/json', authorization: request.headers.authorization ?? '' } }));
      return [response.status, await response.json()];
    }
    const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname)?.[1];
    if (rpc) return [200, await db.rpc(role, user, rpc, body)];

    const table = /^\/rest\/v1\/(\w+)$/.exec(url.pathname)?.[1];
    if (!table) return [404, { message: 'Not implemented by the local backend' }];
    const id = pg.escapeIdentifier;
    const values = [];
    const where = [...url.searchParams].filter(([k]) => k !== 'select').map(([k, v]) => {
      if (v === 'is.null') return `${id(k)} is null`;
      if (!v.startsWith('eq.')) throw new Error(`Filter not implemented: ${v}`);
      return `${id(k)} = $${values.push(v.slice(3))}`;
    }).join(' and ') || 'true';
    const columns = (url.searchParams.get('select') ?? '*').split(',').map((c) => (c === '*' ? c : id(c))).join(', ');
    const rows = await db.as(role, user, (q) => {
      if (request.method === 'GET') return q(`select ${columns} from public.${id(table)} where ${where}`, values);
      if (request.method === 'DELETE') return q(`delete from public.${id(table)} where ${where} returning ${columns}`, values);
      if (request.method === 'PATCH') {
        const set = Object.entries(body).map(([k, v]) => `${id(k)} = $${values.push(v)}`).join(', ');
        return q(`update public.${id(table)} set ${set} where ${where} returning ${columns}`, values);
      }
      throw new Error('Method not implemented');
    });
    return [200, rows];
  }

  const server = createServer(async (request, response) => {
    if (request.method === 'OPTIONS') { response.writeHead(204, cors).end(); return; }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    let result;
    try {
      result = await handle(request, new URL(request.url, 'http://localhost'), Buffer.concat(chunks));
    } catch (error) {
      result = [400, { code: error.code ?? 'XX000', message: error.message, details: error.detail ?? null, hint: null }];
    }
    if (Buffer.isBuffer(result[1])) { response.writeHead(200, { ...cors, 'content-type': 'image/jpeg' }).end(result[1]); return; }
    response.writeHead(result[0], { ...cors, 'content-type': 'application/json' }).end(JSON.stringify(result[1] ?? null));
  });

  // Realtime: Postgres notifications, filtered through RLS for each subscriber.
  await db.admin(`create or replace function public.dev_notify() returns trigger language plpgsql as $$
    begin perform pg_notify('activity', to_jsonb(new)::text); return null; end $$`);
  await db.admin('create or replace trigger dev_notify after update on public.trip_activity for each row execute function public.dev_notify()');
  const subscribers = new Set();
  const listener = await db.pool.connect();
  await listener.query('listen activity');
  listener.on('notification', async ({ payload }) => {
    const record = JSON.parse(payload);
    for (const s of [...subscribers]) {
      if (s.tripId !== record.trip_id) continue;
      const visible = await db.as('authenticated', s.user, (q) => q('select 1 from public.trip_activity where trip_id = $1', [s.tripId])).catch(() => []);
      if (visible.length) s.send('postgres_changes', { ids: [1], data: { schema: 'public', table: 'trip_activity', type: 'UPDATE', commit_timestamp: record.updated_at,
        columns: [{ name: 'trip_id', type: 'uuid' }, { name: 'revision', type: 'int8' }], record, old_record: { trip_id: record.trip_id }, errors: null } });
    }
  });
  const sockets = new WebSocketServer({ server });
  sockets.on('connection', (socket) => {
    const mine = new Map();
    socket.on('message', (raw) => {
      const message = JSON.parse(raw);
      const array = Array.isArray(message); // protocol 2.0 sends arrays, 1.0 objects
      const [joinRef, ref, topic, event, payload] = array ? message : [message.join_ref, message.ref, message.topic, message.event, message.payload];
      const send = (name, data, reply = null) => socket.send(JSON.stringify(array ? [joinRef, reply, topic, name, data] : { join_ref: joinRef, ref: reply, topic, event: name, payload: data }));
      if (event === 'phx_join') {
        const change = payload.config.postgres_changes[0];
        const user = verify(payload.access_token);
        if (!user) { send('phx_reply', { status: 'error', response: { reason: 'Unauthorized' } }, ref); return; }
        const entry = { tripId: change.filter.replace('trip_id=eq.', ''), user, send };
        mine.set(topic, entry); subscribers.add(entry);
        send('phx_reply', { status: 'ok', response: { postgres_changes: [{ id: 1, ...change }] } }, ref);
        send('system', { status: 'ok', extension: 'postgres_changes', message: 'Subscribed to PostgreSQL', channel: topic.replace('realtime:', '') });
      } else {
        if (event === 'phx_leave') { subscribers.delete(mine.get(topic)); mine.delete(topic); }
        if (event !== 'access_token') send('phx_reply', { status: 'ok', response: {} }, ref);
      }
    });
    socket.on('close', () => mine.forEach((entry) => subscribers.delete(entry)));
  });

  await new Promise((resolve, reject) => { server.once('error', reject).listen(port, '127.0.0.1', resolve); });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    dropConnections: () => sockets.clients.forEach((s) => s.terminate()),
    async close() {
      sockets.clients.forEach((s) => s.terminate());
      listener.release(true);
      await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    },
  };
}
