// Request handling shared by both functions. No Deno or npm imports here, so the
// test suite and the local backend run exactly this code under Node.

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export interface Deps {
  /** Returns the user id for a valid access token, otherwise null. */
  getUserId(token: string): Promise<string | null>;
  /** Calls a database function with the service role. */
  rpc: Rpc;
  /** Deletes files from the photo bucket. */
  removeFiles(paths: string[]): Promise<void>;
  /** Key for hashing client IPs before they are stored. */
  ipSecret: string;
  /** Allowed browser origins; empty means any origin. */
  allowedOrigins: string[];
}

export interface Context {
  userId: string;
  body: Record<string, unknown>;
  ipKey: string;
  rpc: Rpc;
  removeFiles(paths: string[]): Promise<void>;
}

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function requireUuid(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new HttpError(400, 'BAD_REQUEST');
  return value;
}

export function createHandler(deps: Deps, action: (ctx: Context) => Promise<unknown>) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get('origin') ?? '';
    const originOk = deps.allowedOrigins.length === 0 || deps.allowedOrigins.includes(origin);
    const headers: Record<string, string> = {
      'Access-Control-Allow-Origin': deps.allowedOrigins.length === 0 ? '*' : originOk ? origin : 'null',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      Vary: 'Origin',
    };
    const reply = (status: number, data: unknown) =>
      new Response(JSON.stringify(data), { status, headers });

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED');
      if (origin && !originOk) throw new HttpError(403, 'FORBIDDEN');

      const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
      const userId = token ? await deps.getUserId(token) : null;
      if (!userId) throw new HttpError(401, 'UNAUTHENTICATED');

      const text = await req.text();
      if (text.length > 4096) throw new HttpError(413, 'BAD_REQUEST');
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        throw new HttpError(400, 'BAD_REQUEST');
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'BAD_REQUEST');

      const ip = (req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
      const ipKey = await hmac(deps.ipSecret, ip);
      const result = await action({ userId, body: body as Record<string, unknown>, ipKey, rpc: deps.rpc, removeFiles: deps.removeFiles });
      return reply(200, result);
    } catch (error) {
      if (error instanceof HttpError) return reply(error.status, { error: error.code });
      console.error('Unhandled function error', error instanceof Error ? error.message : error);
      return reply(500, { error: 'SERVER_ERROR' });
    }
  };
}

const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256(value: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

async function hmac(secret: string, value: string): Promise<string> {
  const encode = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', encode.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  return hex(await crypto.subtle.sign('HMAC', key, encode.encode(value)));
}
