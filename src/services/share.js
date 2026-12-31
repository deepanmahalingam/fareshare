import { load, store } from './storage.js';

// The server keeps only a hash of the token, so the link can be shown again
// only on the device that created it.
export const savedToken = (tripId) => load(`invite.${tripId}`);
export const saveToken = (tripId, token) => store(`invite.${tripId}`, token);

/** The token sits in the URL fragment, which browsers never send to a server. */
export const inviteUrl = (token) => `${location.origin}${location.pathname}#/join/${token}`;
/** Finds the token in a pasted link or message. */
export const tokenFromLink = (text) => /#\/join\/([\w-]{20,})/.exec(text)?.[1] ?? null;
export const inviteMessage = (tripName, url) => `Join “${tripName}” on FareShare to share expenses: ${url}`;
export const whatsappUrl = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Returns false when the share sheet is unavailable; cancelling counts as handled. */
export async function nativeShare(data) {
  if (!navigator.share) return false;
  try {
    await navigator.share(data);
  } catch (error) {
    if (error.name !== 'AbortError') return false;
  }
  return true;
}
