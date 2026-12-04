import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AUTO_ROTATION_SECONDS,
  findRotationPlaylist,
  playlistWithNewTrackAtFront,
  shouldAutoInsertInRotation,
  toRotationItem
} from '../radio-rotation-approve.mjs';

const rotation = {
  id: 'playlist-1793645372547-wyp20',
  name: 'BANDtroductions Rotation',
  items: [
    {type: 'track', id: 'old-one', title: 'Older Song', artist: 'Band A', audioUrl: 'https://example.com/old.mp3', coverUrl: '', profileUrl: '', durationSeconds: 180},
    {type: 'track', id: 'old-two', title: 'Another', artist: 'Band B', audioUrl: 'https://example.com/two.mp3', coverUrl: '', profileUrl: '', durationSeconds: 200.4}
  ],
  totalDurationSeconds: 380.4,
  updatedAt: 1
};

function newSong(overrides = {}) {
  return toRotationItem({
    title: 'Whole Again',
    artist: 'Zack Riot + The Ultraviolet',
    audioUrl: 'https://example.com/whole-again.mp3',
    coverUrl: 'https://example.com/cover.jpg',
    profileUrl: 'https://bandtroductions.com/profile.html?id=abc',
    durationSeconds: 340.5,
    ...overrides
  }, overrides.id || 'zack-riot-the-ultraviolet-whole-again');
}

test('inserts a new approved song at the front and leaves older songs in place', () => {
  const item = newSong();
  const result = playlistWithNewTrackAtFront(rotation, item, 99);
  assert.equal(result.status, 'inserted');
  assert.equal(result.playlist.items.length, 3);
  assert.equal(result.playlist.items[0].id, item.id);
  assert.equal(result.playlist.items[0].title, 'Whole Again');
  assert.equal(result.playlist.items[1].id, 'old-one');
  assert.equal(result.playlist.items[2].id, 'old-two');
  assert.equal(result.playlist.totalDurationSeconds, 720.9);
  assert.equal(result.playlist.updatedAt, 99);
  assert.equal(rotation.items.length, 2);
});

test('does not shuffle or move older songs when inserting a second new track', () => {
  const first = playlistWithNewTrackAtFront(rotation, newSong(), 99).playlist;
  const second = playlistWithNewTrackAtFront(first, newSong({title: 'Save My Soul', artist: 'DR Groove', durationSeconds: 211.7, id: 'dr-groove-save-my-soul'}), 100).playlist;
  assert.deepEqual(second.items.map(item => item.id), [
    'dr-groove-save-my-soul',
    'zack-riot-the-ultraviolet-whole-again',
    'old-one',
    'old-two'
  ]);
});

test('does not insert a duplicate or move a song already on the rotation', () => {
  const item = newSong();
  const inserted = playlistWithNewTrackAtFront(rotation, item, 99).playlist;
  const again = playlistWithNewTrackAtFront(inserted, item, 100);
  assert.equal(again.status, 'already-present');
  assert.equal(again.playlist.items[0].id, item.id);
  assert.equal(again.playlist.updatedAt, 99);
});

test('skips radio-show-length tracks so they cannot swamp the loop', () => {
  const long = newSong({durationSeconds: MAX_AUTO_ROTATION_SECONDS + 1, title: 'Long Show', id: 'long-show'});
  const result = playlistWithNewTrackAtFront(rotation, long, 99);
  assert.equal(result.status, 'skipped');
  assert.equal(result.reason, 'not-eligible');
  assert.equal(shouldAutoInsertInRotation(long), false);
  assert.equal(result.playlist.items.length, 2);
});

test('skips items with no audio or invalid duration', () => {
  assert.equal(playlistWithNewTrackAtFront(rotation, newSong({audioUrl: ''}), 99).status, 'skipped');
  assert.equal(playlistWithNewTrackAtFront(rotation, newSong({durationSeconds: 0}), 99).status, 'skipped');
  assert.equal(playlistWithNewTrackAtFront(null, newSong(), 99).status, 'missing-playlist');
});

test('finds the Rotation by id or name', () => {
  const playlists = {
    other: {name: 'Midday Mix', items: []},
    'playlist-1793645372547-wyp20': {name: 'BANDtroductions Rotation', items: []}
  };
  assert.equal(findRotationPlaylist(playlists).name, 'BANDtroductions Rotation');
  assert.equal(findRotationPlaylist([{id: 'x', name: 'BANDtroductions Rotation'}]).id, 'x');
});

test('toRotationItem only copies playlist fields', () => {
  const item = toRotationItem({
    title: 'Save My Soul',
    artist: 'DR Groove',
    audioUrl: 'https://example.com/soul.mp3',
    coverUrl: 'https://example.com/soul.jpg',
    profileUrl: 'https://bandtroductions.com/profile.html?id=1',
    durationSeconds: 211.7,
    contactEmail: 'should-not-copy@example.com',
    notes: 'secret'
  }, 'dr-groove-save-my-soul');
  assert.deepEqual(Object.keys(item).sort(), ['artist', 'audioUrl', 'coverUrl', 'durationSeconds', 'id', 'profileUrl', 'title', 'type']);
  assert.equal(item.contactEmail, undefined);
});
