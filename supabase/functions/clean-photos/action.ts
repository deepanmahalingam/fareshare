import type { Context } from '../_shared/http.ts';

/**
 * Deletes stored files whose photo is already gone from the database. The list
 * comes only from the database, so any signed-in user can safely trigger it.
 */
export async function cleanPhotos({ rpc, removeFiles }: Context) {
  const paths = await rpc('service_photo_cleanup_list', {}) as string[];
  if (paths.length) {
    await removeFiles(paths);
    await rpc('service_photo_cleanup_done', { p_paths: paths });
  }
  return { removed: paths.length };
}
