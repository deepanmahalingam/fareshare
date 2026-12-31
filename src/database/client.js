import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const isConfigured = Boolean(url && key);

const TIMEOUT_MS = 20_000;
const fetchWithTimeout = (input, init = {}) => {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  return fetch(input, { ...init, signal: init.signal && AbortSignal.any ? AbortSignal.any([init.signal, timeout]) : init.signal ?? timeout });
};

export const supabase = isConfigured
  ? createClient(url, key, {
      auth: { storageKey: 'fareshare.auth', detectSessionInUrl: false },
      global: { fetch: fetchWithTimeout },
    })
  : null;
