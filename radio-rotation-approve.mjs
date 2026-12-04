// Deterministic helper: on approve, put a new song at the front of the
// BANDtroductions Rotation playlist. No shuffle. Older songs stay put.
export const ROTATION_PLAYLIST_ID = 'playlist-1793645372547-wyp20';
export const ROTATION_PLAYLIST_NAME = 'BANDtroductions Rotation';
// Radio-show-length recordings would swamp the ~104-minute loop.
export const MAX_AUTO_ROTATION_SECONDS = 15 * 60;

export function toRotationItem(track, id) {
  return {
    type: 'track',
    id: String(id || ''),
    title: String(track?.title || 'Untitled'),
    artist: String(track?.artist || 'Unknown Artist'),
    audioUrl: String(track?.audioUrl || ''),
    coverUrl: String(track?.coverUrl || ''),
    profileUrl: String(track?.profileUrl || ''),
    durationSeconds: Number(track?.durationSeconds) || 0
  };
}

export function shouldAutoInsertInRotation(item) {
  const duration = Number(item?.durationSeconds);
  return Boolean(
    item &&
    item.type === 'track' &&
    item.id &&
    item.audioUrl &&
    Number.isFinite(duration) &&
    duration > 0 &&
    duration <= MAX_AUTO_ROTATION_SECONDS
  );
}

export function findRotationPlaylist(playlists) {
  const list = Array.isArray(playlists)
    ? playlists
    : Object.entries(playlists || {}).map(([id, playlist]) => ({id, ...playlist}));
  return list.find(playlist => playlist.id === ROTATION_PLAYLIST_ID)
    || list.find(playlist => playlist.name === ROTATION_PLAYLIST_NAME)
    || null;
}

export function playlistWithNewTrackAtFront(playlist, item, now = Date.now()) {
  if (!playlist) return {status: 'missing-playlist'};
  if (!shouldAutoInsertInRotation(item)) return {status: 'skipped', reason: 'not-eligible', playlist};
  const items = Array.isArray(playlist.items) ? playlist.items : [];
  if (items.some(existing => existing && existing.id === item.id)) {
    return {status: 'already-present', playlist};
  }
  const nextItems = [item, ...items];
  const totalDurationSeconds = Math.round(nextItems.reduce((sum, entry) => sum + Number(entry?.durationSeconds || 0), 0) * 10) / 10;
  return {
    status: 'inserted',
    playlist: {
      ...playlist,
      items: nextItems,
      totalDurationSeconds,
      updatedAt: now
    }
  };
}
