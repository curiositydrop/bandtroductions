// Link-in-Bio link list. No DOM, no Firebase. The public page and the website editor share this.

export const LINK_DEFAULTS = { background: '#0b100f', text: '#eef4ee', accent: '#c3ec77' };

const MUSIC = [
  { label: 'Spotify', keys: ['spotify', 'spotifyUrl'], hosts: ['spotify.com'] },
  { label: 'Apple Music', keys: ['appleMusic', 'appleMusicUrl'], hosts: ['music.apple.com', 'itunes.apple.com'] },
  { label: 'YouTube Music', keys: ['youtubeMusic', 'youtubeMusicUrl'], hosts: ['music.youtube.com'] },
  { label: 'YouTube', keys: ['youtube', 'youtubeUrl'], hosts: ['youtube.com', 'youtu.be', 'm.youtube.com', 'youtube-nocookie.com'] },
  { label: 'Bandcamp', keys: ['bandcamp', 'bandcampUrl'], hosts: ['bandcamp.com'] },
  { label: 'SoundCloud', keys: ['soundcloud', 'soundcloudUrl'], hosts: ['soundcloud.com'] },
  { label: 'Amazon Music', keys: ['amazonMusic', 'amazonMusicUrl'], hosts: ['music.amazon.com'] },
  { label: 'Tidal', keys: ['tidal', 'tidalUrl'], hosts: ['tidal.com'] },
  { label: 'Deezer', keys: ['deezer', 'deezerUrl'], hosts: ['deezer.com'] },
  { label: 'Pandora', keys: ['pandora', 'pandoraUrl'], hosts: ['pandora.com'] }
];

const SOCIAL = [
  { label: 'Instagram', keys: ['instagram', 'instagramUrl'], hosts: ['instagram.com'] },
  { label: 'Facebook', keys: ['facebook', 'facebookUrl'], hosts: ['facebook.com', 'fb.com', 'fb.me'] },
  { label: 'TikTok', keys: ['tiktok', 'tiktokUrl'], hosts: ['tiktok.com'] },
  { label: 'X', keys: ['x', 'twitter', 'xUrl', 'twitterUrl'], hosts: ['x.com', 'twitter.com'] },
  { label: 'Threads', keys: ['threads', 'threadsUrl'], hosts: ['threads.net'] },
  { label: 'Bluesky', keys: ['bluesky', 'blueskyUrl'], hosts: ['bsky.app'] }
];

function luminance(hex) {
  return hex.slice(1).match(/../g).map(part => parseInt(part, 16) / 255).map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
}

function contrast(a, b) {
  const left = luminance(a);
  const right = luminance(b);
  return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

export function safeHttp(value) {
  const raw = String(value || '').trim();
  if (!raw || /%0[ad]/i.test(raw)) return '';
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    return url.href;
  } catch {
    return '';
  }
}

export function normalizeLinkInBioLinks(input) {
  const links = [];
  for (const item of (Array.isArray(input) ? input : []).slice(0, 12)) {
    if (links.length >= 6) break;
    const label = String(item?.label || '').trim().slice(0, 60);
    const url = safeHttp(item?.url);
    if (!label || !url) continue;
    links.push({ label, url });
  }
  return links;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function hostMatches(hostname, hosts) {
  return hosts.some(host => hostname === host || hostname.endsWith('.' + host));
}

function textValue(value) {
  if (Array.isArray(value)) return value.map(item => String(item || '').trim()).filter(Boolean).join(', ');
  return String(value || '').trim();
}

export function linkTheme(settings) {
  const theme = { ...LINK_DEFAULTS };
  const input = settings?.theme || {};
  for (const key of Object.keys(theme)) {
    if (/^#[0-9a-f]{6}$/i.test(input[key] || '')) theme[key] = input[key];
  }
  if (contrast(theme.background, theme.text) < 4.5 || contrast(theme.background, theme.accent) < 3) Object.assign(theme, LINK_DEFAULTS);
  const buttonText = contrast(theme.accent, '#000000') >= contrast(theme.accent, '#ffffff') ? '#000000' : '#ffffff';
  return { background: theme.background, text: theme.text, accent: theme.accent, buttonText };
}

export function linkArt(profile = {}, settings = {}) {
  const portrait = safeHttp(settings.imageUrl) || safeHttp(profile.imageUrl) || safeHttp(profile.avatarUrl) || safeHttp(profile.photoURL);
  const cover = safeHttp(settings.bannerImageUrl) || safeHttp(profile.bannerImageUrl) || safeHttp(profile.coverImageUrl);
  return { portrait, cover };
}

export function linkName(profile = {}) {
  return textValue(profile.displayName || profile.name) || 'Artist';
}

export function linkInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const letters = (parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '');
  return letters.toUpperCase() || 'BT';
}

export function linkMeta(profile = {}) {
  const genre = textValue(profile.genre);
  const location = textValue(profile.location) || [profile.city, profile.region, profile.country].map(item => textValue(item)).filter(Boolean).join(', ');
  return [genre, location].filter(Boolean).join(' · ');
}

export function linkSnippet(profile = {}, settings = {}) {
  const hasTagline = settings && Object.prototype.hasOwnProperty.call(settings, 'tagline');
  const tagline = hasTagline ? textValue(settings.tagline) : '';
  const bio = textValue(String(profile.bio || '').replace(/\s+/g, ' '));
  const source = tagline || bio;
  if (!source) return '';
  if (source.length <= 140) return source;
  const cut = source.slice(0, 137).replace(/\s+\S*$/, '');
  return (cut || source.slice(0, 137)) + '…';
}

export function mailingListEnabled(settings = {}) {
  const fan = settings?.fanList;
  if (fan && typeof fan === 'object' && fan.enabled === false) return false;
  return true;
}

function sectionOn(settings, id) {
  return settings?.sections?.[id] !== false;
}

function extraEntries(profile) {
  const entries = [];
  for (const key of ['socialLinks', 'links']) {
    if (!Array.isArray(profile?.[key])) continue;
    for (const item of profile[key]) {
      if (typeof item === 'string') entries.push({ url: item, label: '' });
      else if (item && typeof item === 'object') entries.push({ url: item.url || item.href || '', label: item.label || item.name || item.title || '' });
    }
  }
  if (profile?.mediaLink) entries.push({ url: profile.mediaLink, label: '' });
  return entries;
}

function pushUnique(list, seen, item) {
  const url = safeHttp(item.href || item.url);
  if (!url || seen.has(url)) return;
  seen.add(url);
  list.push({ label: item.label, href: url, group: item.group, external: true });
}

function collectPlatforms(profile, platforms, seen) {
  const found = [];
  const present = new Set();
  for (const platform of platforms) {
    for (const key of platform.keys) {
      const url = safeHttp(profile?.[key]);
      if (!url) continue;
      pushUnique(found, seen, { label: platform.label, href: url, group: platform.group || 'social' });
      present.add(platform.label);
      break;
    }
  }
  for (const entry of extraEntries(profile)) {
    const url = safeHttp(entry.url);
    const hostname = hostOf(url);
    const platform = platforms.find(item => hostMatches(hostname, item.hosts));
    if (!platform || present.has(platform.label)) continue;
    pushUnique(found, seen, { label: platform.label, href: url, group: platform.group || 'social' });
    present.add(platform.label);
  }
  return found;
}

function collectWebsite(profile, seen) {
  for (const key of ['website', 'websiteUrl']) {
    const url = safeHttp(profile?.[key]);
    const hostname = hostOf(url);
    if (!url || hostname === 'bandtroductions.com' || seen.has(url)) continue;
    seen.add(url);
    return { label: 'Website', href: url, group: 'social', external: true };
  }
  return null;
}

export function buildLinkInBio({ profileId, profile = {}, settings = {}, merchAvailable = false, hasShows = false } = {}) {
  const id = encodeURIComponent(profileId || '');
  const links = [
    { label: 'Official VIP Website', href: `/website-pilot?id=${id}`, group: 'primary', external: false },
    { label: 'Electronic Press Kit / Booking', href: `/epk?id=${id}`, group: 'primary', external: false }
  ];
  if (merchAvailable && sectionOn(settings, 'merch')) links.push({ label: 'Merch Store', href: `/website-pilot?id=${id}#/merch`, group: 'primary', external: false });
  if (hasShows && sectionOn(settings, 'shows')) links.push({ label: 'Upcoming Shows', href: `/website-pilot?id=${id}#/shows`, group: 'primary', external: false });
  const seen = new Set();
  const music = collectPlatforms(profile, MUSIC.map(item => ({ ...item, group: 'music' })), seen);
  const social = collectPlatforms(profile, SOCIAL.map(item => ({ ...item, group: 'social' })), seen);
  const website = collectWebsite(profile, seen);
  links.push(...music, ...social);
  if (website) links.push(website);
  for (const entry of extraEntries(profile)) {
    const url = safeHttp(entry.url);
    const label = textValue(entry.label).slice(0, 60);
    const hostname = hostOf(url);
    if (!url || !label || seen.has(url) || hostname === 'bandtroductions.com') continue;
    if (MUSIC.some(item => hostMatches(hostname, item.hosts)) || SOCIAL.some(item => hostMatches(hostname, item.hosts))) continue;
    seen.add(url);
    links.push({ label, href: url, group: 'social', external: true });
  }
  if (mailingListEnabled(settings)) {
    links.push({ label: 'Join Our Mailing List', href: `/website-pilot?id=${id}#fan-list`, group: 'more', external: false });
  }
  for (const item of normalizeLinkInBioLinks(settings.linkInBioLinks)) {
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    links.push({ label: item.label, href: item.url, group: 'more', external: true });
  }
  return links;
}
