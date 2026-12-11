import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLinkInBio,
  linkArt,
  linkMeta,
  linkSnippet,
  linkTheme,
  mailingListEnabled,
  normalizeLinkInBioLinks,
  safeHttp
} from '../links-page.js';

const id = 'EH63rrsL2kPDjevdR5GsWEtsne92';

test('http links reject scripts, mail, and credentials', () => {
  assert.equal(safeHttp('https://open.spotify.com/artist/abc'), 'https://open.spotify.com/artist/abc');
  assert.equal(safeHttp('http://example.com/path'), 'http://example.com/path');
  assert.equal(safeHttp('mailto:band@example.com'), '');
  assert.equal(safeHttp('javascript:alert(1)'), '');
  assert.equal(safeHttp('https://user:pass@example.com'), '');
  assert.equal(safeHttp('https://example.com/%0aevil'), '');
});

test('custom links keep six labeled http links', () => {
  const links = normalizeLinkInBioLinks([
    { label: ' Tour dates ', url: 'https://example.com/tours' },
    { label: 'Email', url: 'mailto:band@example.com' },
    { label: '', url: 'https://example.com/blank' },
    { label: 'One', url: 'https://example.com/1' },
    { label: 'Two', url: 'https://example.com/2' },
    { label: 'Three', url: 'https://example.com/3' },
    { label: 'Four', url: 'https://example.com/4' },
    { label: 'Five', url: 'https://example.com/5' },
    { label: 'Six', url: 'https://example.com/6' }
  ]);
  assert.deepEqual(links.map(link => link.label), ['Tour dates', 'One', 'Two', 'Three', 'Four', 'Five']);
  assert.equal(links[0].url, 'https://example.com/tours');
});

test('primary links stay, and empty merch, shows, and mailing stay off', () => {
  const links = buildLinkInBio({
    profileId: id,
    profile: { displayName: 'Lethal CreeD' },
    settings: { fanList: { enabled: false }, sections: { merch: false, shows: false } },
    merchAvailable: true,
    hasShows: true
  });
  assert.deepEqual(links.map(link => link.label), ['Official VIP Website', 'Electronic Press Kit / Booking']);
  assert.equal(links[0].href, `/website-pilot?id=${id}`);
  assert.equal(links[1].href, `/epk?id=${id}`);
});

test('music, social, merch, shows, mailing, and custom links render once', () => {
  const links = buildLinkInBio({
    profileId: id,
    profile: {
      spotify: 'https://open.spotify.com/artist/abc',
      spotifyUrl: 'https://open.spotify.com/artist/duplicate',
      instagramUrl: 'https://instagram.com/lethalcreed',
      youtubeUrl: 'https://www.youtube.com/@lethalcreed',
      mediaLink: 'https://youtu.be/abcdefghijk',
      website: 'https://bandtroductions.com/profile.html?id=' + id,
      websiteUrl: 'https://lethalcreed.example',
      socialLinks: [
        { label: 'TikTok', url: 'https://www.tiktok.com/@lethalcreed' },
        { label: 'Patreon', url: 'https://www.patreon.com/lethalcreed' }
      ]
    },
    settings: {
      linkInBioLinks: [{ label: 'Live archive', url: 'https://example.com/live' }]
    },
    merchAvailable: true,
    hasShows: true
  });
  assert.deepEqual(links.map(link => link.label), [
    'Official VIP Website',
    'Electronic Press Kit / Booking',
    'Merch Store',
    'Upcoming Shows',
    'Spotify',
    'YouTube',
    'Instagram',
    'TikTok',
    'Website',
    'Patreon',
    'Join Our Mailing List',
    'Live archive'
  ]);
  assert.equal(links.find(link => link.label === 'Merch Store').href, `/website-pilot?id=${id}#/merch`);
  assert.equal(links.find(link => link.label === 'Upcoming Shows').href, `/website-pilot?id=${id}#/shows`);
  assert.equal(links.find(link => link.label === 'Join Our Mailing List').href, `/website-pilot?id=${id}#fan-list`);
  assert.equal(links.find(link => link.label === 'Spotify').href, 'https://open.spotify.com/artist/abc');
  assert.equal(links.filter(link => link.label === 'YouTube').length, 1);
});

test('mailing list follows the website signup switch', () => {
  assert.equal(mailingListEnabled({}), true);
  assert.equal(mailingListEnabled({ fanList: { enabled: true } }), true);
  assert.equal(mailingListEnabled({ fanList: { enabled: false } }), false);
});

test('theme falls back when contrast is too low, and art prefers the portrait', () => {
  assert.equal(linkTheme({ theme: { background: '#111111', text: '#222222', accent: '#333333' } }).accent, '#c3ec77');
  assert.equal(linkTheme({ theme: { background: '#111111', text: '#f4f4f4', accent: '#ffcc00' } }).accent, '#ffcc00');
  assert.deepEqual(linkArt(
    { imageUrl: 'https://example.com/avatar.jpg', bannerImageUrl: 'https://example.com/cover.jpg' },
    { imageUrl: 'javascript:alert(1)' }
  ), {
    portrait: 'https://example.com/avatar.jpg',
    cover: 'https://example.com/cover.jpg'
  });
});

test('header copy uses the published tagline, then a short bio', () => {
  assert.equal(linkMeta({ genre: ['Hard Rock', 'Metal'], city: 'Portland', region: 'Maine' }), 'Hard Rock, Metal · Portland, Maine');
  assert.equal(linkSnippet({ bio: 'A longer story.' }, { tagline: 'No apologies.' }), 'No apologies.');
  assert.equal(linkSnippet({ bio: 'A longer story.' }, {}), 'A longer story.');
  assert.equal(linkSnippet({ bio: 'word '.repeat(40) }, {}).endsWith('…'), true);
});
