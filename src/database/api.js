// Every request the app makes to Supabase. All of them throw AppError.
import { AppError, toAppError } from '../app/errors.js';
import { supabase } from './client.js';

async function run(request) {
  let result;
  try {
    result = await request;
  } catch (error) {
    throw toAppError(error);
  }
  if (result.error) throw toAppError(result.error);
  return result.data;
}
const rpc = (name, args) => run(supabase.rpc(name, args));

async function invoke(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return data;
  const detail = await error.context?.json?.().catch(() => null);
  throw detail?.error ? new AppError(detail.error) : toAppError(error);
}

// Trips
export const myTrips = () => rpc('my_trips');
export const createTrip = (trip) => rpc('create_trip', trip);
export const tripOverview = (tripId) =>
  rpc('trip_overview', { p_trip: tripId, p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
async function requireRow(request) {
  const rows = await run(request);
  if (!rows.length) throw new AppError('FORBIDDEN');
}
export const updateTrip = (tripId, fields) =>
  requireRow(supabase.from('trips').update(fields).eq('id', tripId).select('id'));
export const restoreTrip = (tripId) => rpc('restore_trip', { p_trip: tripId });

// Archiving and deleting need everyone's approval. Both return 'pending',
// 'archived' or 'deleted'; a vote against returns 'withdrawn'.
export const requestClosure = (tripId, action) => rpc('request_closure', { p_trip: tripId, p_action: action });
export const voteClosure = (tripId, closureId, approve) => rpc('vote_closure', { p_trip: tripId, p_closure: closureId, p_approve: approve });
export const openClosures = () => run(supabase.from('trip_closures').select('trip_id,action'));

// Photos
const bucket = () => supabase.storage.from('trip-photos');
export const setAlbum = (tripId, url) => rpc('set_album', { p_trip: tripId, p_url: url });
export const addPhoto = (args) => rpc('add_photo', args);
export const finishPhoto = (id) => rpc('finish_photo', { p_id: id });
export const deletePhoto = (id) => rpc('delete_photo', { p_id: id });
export const listPhotos = (tripId, page = {}) => rpc('list_photos', { p_trip: tripId, ...page });
export const storePhoto = (path, blob) => run(bucket().upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' }));
export const signPhotos = (paths, seconds) => run(bucket().createSignedUrls(paths, seconds));
export const fetchPhoto = (path) => run(bucket().download(path));
export const cleanPhotos = () => invoke('clean-photos', {});

// Participants
export const addParticipant = (tripId, name) => rpc('add_participant', { p_trip: tripId, p_name: name });
export const renameParticipant = (memberId, name) => rpc('rename_participant', { p_member: memberId, p_name: name });
export const removeParticipant = (memberId, force) => rpc('remove_participant', { p_member: memberId, p_force: force });
export const restoreParticipant = (memberId) => rpc('restore_participant', { p_member: memberId });
export const releaseParticipant = (memberId) => rpc('release_participant', { p_member: memberId });

// Expenses
export const saveExpense = (args) => rpc('save_expense', args);
export const deleteExpense = (id) => rpc('delete_expense', { p_id: id });
export const listExpenses = (tripId, filters = {}) => rpc('list_expenses', { p_trip: tripId, ...filters });
export async function allExpenses(tripId) {
  const all = [];
  for (;;) {
    const last = all.at(-1);
    const page = await listExpenses(tripId, {
      p_oldest_first: true, p_limit: 200, ...(last && { p_after_at: last.expense_at, p_after_id: last.id }),
    });
    all.push(...page);
    if (page.length < 200) return all;
  }
}

// Settlements
export const recordSettlement = (args) => rpc('record_settlement', args);
export const reverseSettlement = (id) => rpc('reverse_settlement', { p_id: id });

// Invitations
export const createInvitation = (tripId, expiresInDays) =>
  invoke('manage-invitation', { action: 'create', tripId, expiresInDays });
export const revokeInvitation = (tripId) => invoke('manage-invitation', { action: 'revoke', tripId });
export const previewInvitation = (token) => invoke('join-trip', { action: 'preview', token });
export const joinTrip = (token, choice) => invoke('join-trip', { action: 'join', token, ...choice });
export const liveInvitation = async (tripId) =>
  (await run(supabase.from('trip_invitations').select('id,expires_at,created_at').eq('trip_id', tripId).is('revoked_at', null)))[0] ?? null;
