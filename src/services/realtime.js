import { supabase } from '../database/client.js';

/**
 * Calls onChange whenever anything in the trip changes, and after every
 * reconnection, since events sent while offline are not replayed.
 * onStatus receives 'live' or 'connecting'.
 */
export function watchTrip(tripId, { onChange, onStatus }) {
  const channel = supabase
    .channel(`trip:${tripId}`)
    .on('postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'trip_activity', filter: `trip_id=eq.${tripId}` },
      (payload) => onChange(payload.new.revision))
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        onStatus('live');
        onChange(null);
      } else {
        onStatus('connecting');
      }
    });
  return () => { supabase.removeChannel(channel); };
}
