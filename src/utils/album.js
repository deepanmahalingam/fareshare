// Links to shared Google albums. The database accepts exactly the same addresses.
const SHARED = /https:\/\/(?:photos\.app\.goo\.gl\/|photos\.google\.com\/share\/|drive\.google\.com\/(?:drive\/|file\/|open\?))[^\s"<>]+/;

/** The link inside pasted text, or why it can't be used: 'private' or 'unknown'. */
export function readAlbumLink(text) {
  const url = SHARED.exec(text)?.[0];
  if (url) return { url };
  // The address bar of your own album works only for you.
  return { problem: /photos\.google\.com\//.test(text) ? 'private' : 'unknown' };
}
export const albumName = (url) => (url.startsWith('https://drive.') ? 'Google Drive' : 'Google Photos');
