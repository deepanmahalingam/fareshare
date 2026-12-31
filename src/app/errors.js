const MESSAGES = {
  NETWORK: 'No connection. Check your internet and try again.',
  NOT_FOUND: 'This was not found, or you no longer have access to it.',
  FORBIDDEN: 'You don’t have permission to do that.',
  CONFLICT: 'Someone else changed this at the same time. Refresh and try again.',
  TRIP_ARCHIVED: 'This trip is archived. Restore it to make changes.',
  SPLIT_MISMATCH: 'The shares must add up to the expense amount.',
  MEMBER_REMOVED: 'A removed participant can’t be added to an expense.',
  EXCEEDS_BALANCE: 'This is more than is currently owed. Someone may have just recorded it.',
  NOT_SETTLED: 'Settle all balances first. Someone may have just added an expense.',
  CLOSURE_OPEN: 'Someone already asked to archive or delete this trip. Refresh to see it.',
  CLOSURE_GONE: 'That request was cancelled or changed. Refresh to see the latest.',
  TOO_MANY_PHOTOS: 'This trip has its 30 photos. Put the rest in a shared album.',
  PHOTO_INCOMPLETE: 'The photo did not upload completely. Try again.',
  BAD_ALBUM_LINK: 'Use a sharing link from Google Photos or Google Drive.',
  BAD_PHOTO: 'This photo can’t be read. Try a JPEG or PNG.',
  NAME_TAKEN: 'That name is already used in this trip.',
  INVALID_NAME: 'Enter a name of up to 40 characters.',
  TOO_MANY_MEMBERS: 'This trip has reached its participant limit.',
  CANNOT_REMOVE_CREATOR: 'The trip creator can’t be removed.',
  OUTSTANDING_BALANCE: 'This participant still has an outstanding balance.',
  INVITE_INVALID: 'This invitation link is not valid any more. Ask the trip creator for a new one.',
  INVITE_EXPIRED: 'This invitation link has expired. Ask the trip creator for a new one.',
  RATE_LIMITED: 'Too many attempts. Wait 10 minutes and try again.',
  REMOVED_FROM_TRIP: 'You were removed from this trip. Ask the trip creator to restore you.',
  UNAUTHENTICATED: 'Your session has ended. Reload the page and try again.',
  ANONYMOUS_DISABLED: 'Anonymous sign-ins are turned off in the Supabase project.',
};

export class AppError extends Error {
  constructor(code) {
    super(MESSAGES[code] ?? 'Something went wrong. Please try again.');
    this.code = code;
  }
}

/** Converts a Supabase error (or fetch failure) to an AppError. */
export function toAppError(error) {
  if (error instanceof AppError) return error;
  const text = error?.message ?? '';
  if (MESSAGES[text]) return new AppError(text);
  if (/anonymous sign-ins are disabled/i.test(text)) return new AppError('ANONYMOUS_DISABLED');
  if (/fetch|network|load failed|timed? ?out|aborted/i.test(`${error?.name} ${text}`)) return new AppError('NETWORK');
  if (error?.code === '23503' && /trips/.test(`${text} ${error.details}`)) return new AppError('CONFLICT');
  console.error('Unexpected error', error);
  return new AppError('UNKNOWN');
}
