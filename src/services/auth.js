import { AppError, toAppError } from '../app/errors.js';
import { supabase } from '../database/client.js';

/**
 * The stored session, or null on a device that has never signed in.
 * A failed token refresh throws. It must never be mistaken for "no session":
 * signing in again would replace the user's identity with a new one.
 */
export async function currentSession() {
  // Fail at once when offline; supabase-js would retry a refresh for up to 30 seconds.
  if (navigator.onLine === false) throw new AppError('NETWORK');
  const { data, error } = await supabase.auth.getSession();
  if (error) throw toAppError(error);
  return data.session;
}

let pending = null;
/** Creates the anonymous user on first need (creating or joining a trip). */
export function ensureSession() {
  pending ??= (async () => {
    if (await currentSession()) return;
    const { error } = await supabase.auth.signInAnonymously();
    if (error) throw toAppError(error);
    // Ask the browser not to evict our storage, where the identity lives.
    navigator.storage?.persist?.().catch(() => {});
  })().finally(() => { pending = null; });
  return pending;
}
