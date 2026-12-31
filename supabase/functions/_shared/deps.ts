// Deno wiring: builds the real dependencies from the function environment.
import { createClient } from 'npm:@supabase/supabase-js@2';
import type { Deps } from './http.ts';

function secretKey(): string {
  // New projects expose named secret keys; older ones only the service_role key.
  const named = Deno.env.get('SUPABASE_SECRET_KEYS');
  const key = (named && JSON.parse(named).default) || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) throw new Error('No Supabase secret key in the function environment');
  return key;
}

export function createDeps(): Deps {
  const key = secretKey();
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async getUserId(token) {
      const { data, error } = await admin.auth.getUser(token);
      return error ? null : data.user.id;
    },
    async rpc(fn, args) {
      const { data, error } = await admin.rpc(fn, args);
      if (error) throw new Error(`${fn}: ${error.message}`);
      return data;
    },
    async removeFiles(paths) {
      const { error } = await admin.storage.from('trip-photos').remove(paths);
      if (error) throw new Error(`remove photos: ${error.message}`);
    },
    ipSecret: key,
    allowedOrigins: (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((o) => o.trim()).filter(Boolean),
  };
}
