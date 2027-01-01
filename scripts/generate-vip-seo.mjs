#!/usr/bin/env node
// Builds crawlable VIP pages from public Firestore profile data.
// Read-only. Does not write to Firebase.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { websiteMerchAccess } from '../botw-comp-access.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://bandtroductions.com';
const KEY = 'AIzaSyBYvp4LDFplzcTqlPK_OI8NovAHc1tS7NU';
const PROJECT = 'bandtroductions-dev';
const SOCIAL_KEYS = ['website', 'youtubeUrl', 'youtube', 'instagram', 'instagramUrl', 'facebook', 'facebookUrl', 'spotify', 'spotifyUrl', 'bandcamp', 'bandcampUrl', 'soundcloud', 'soundcloudUrl', 'tiktok', 'tiktokUrl'];

function decode(value) {
  if (!value || typeof value !== 'object') return '';
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode);
  if ('mapValue' in value) {
    const out = {};
    for (const [key, child] of Object.entries(value.mapValue.fields || {})) out[key] = decode(child);
    return out;
  }
  return '';
}

function fieldsOf(doc) {
  const out = { id: String(doc.name || '').split('/').pop() };
  for (const [key, value] of Object.entries(doc.fields || {})) out[key] = decode(value);
  return out;
}

async function runQuery(collectionId) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents:runQuery?key=${KEY}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: { fieldFilter: { field: { fieldPath: 'published' }, op: 'EQUAL', value: { booleanValue: true } } },
        limit: 300
      }
    })
  });
  if (!response.ok) return [];
  const rows = await response.json();
  return rows.map(row => row.document).filter(Boolean).map(fieldsOf);
}

function slugify(name, id) {
  const slug = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return slug || `band-${String(id || '').slice(0, 8).toLowerCase()}`;
}

function https(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function clip(text, max = 155) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : clean;
}

function esc(value) {
  return String(value || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function membersOf(profile) {
  const raw = profile.members;
  if (Array.isArray(raw)) return raw.map(item => String(item?.name || item || '').trim()).filter(Boolean);
  return String(raw || '').split(/\n|,/).map(item => item.trim()).filter(Boolean);
}

function pageUrl(slug, profileId) {
  const rootFile = path.join(root, `${slug}.html`);
  if (!fs.existsSync(rootFile) && !fs.existsSync(path.join(root, slug))) return `${SITE}/${slug}/`;
  return `${SITE}/vip/${slug}/`;
}

function outputDir(slug) {
  const rootFile = path.join(root, `${slug}.html`);
  if (!fs.existsSync(rootFile)) return path.join(root, slug);
  return path.join(root, 'vip', slug);
}

function faqFor(profile) {
  const name = profile.displayName;
  const genre = Array.isArray(profile.genre) ? profile.genre.join(', ') : String(profile.genre || '').trim();
  const place = String(profile.location || [profile.city, profile.region, profile.country].filter(Boolean).join(', ')).trim();
  const booking = String(profile.bookingEmail || '').trim();
  const items = [
    { q: `Who is ${name}?`, a: clip(profile.bio, 300) || `${name} is an independent artist on BANDtroductions.` },
    genre ? { q: `What genre is ${name}?`, a: `${name} plays ${genre}.` } : null,
    place ? { q: `Where is ${name} from?`, a: `${name} is from ${place}.` } : null,
    { q: `How do I book ${name}?`, a: booking ? `Booking contact: ${booking}.` : `Open the ${name} website booking section or the BANDtroductions profile to get in touch.` }
  ].filter(Boolean);
  return items;
}

function renderPage(profile, extras) {
  const name = String(profile.displayName || '').trim();
  const slug = slugify(name, profile.id);
  const url = pageUrl(slug, profile.id);
  const genre = Array.isArray(profile.genre) ? profile.genre.join(', ') : String(profile.genre || '').trim();
  const place = String(profile.location || [profile.city, profile.region, profile.country].filter(Boolean).join(', ')).trim();
  const desc = clip(profile.bio) || clip(`${name}${genre ? ` — ${genre}` : ''}${place ? ` from ${place}` : ''}. Official band website on BANDtroductions.`);
  const image = https(profile.bannerImageUrl || profile.imageUrl || profile.avatarUrl);
  const sameAs = [...new Set(SOCIAL_KEYS.map(key => https(profile[key])).filter(Boolean))];
  const members = membersOf(profile);
  const faq = faqFor(profile);
  const graph = [
    {
      '@type': 'MusicGroup',
      '@id': `${url}#band`,
      name,
      url,
      description: desc,
      ...(genre ? { genre } : {}),
      ...(place ? { location: { '@type': 'Place', name: place } } : {}),
      ...(image ? { image } : {}),
      ...(sameAs.length ? { sameAs } : {}),
      ...(members.length ? { member: members.map(member => ({ '@type': 'Person', name: member })) } : {})
    },
    {
      '@type': 'FAQPage',
      '@id': `${url}#faq`,
      mainEntity: faq.map(item => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a }
      }))
    }
  ];
  for (const track of extras.tracks) {
    graph.push({ '@type': 'MusicRecording', name: track.title, byArtist: { '@id': `${url}#band` }, ...(track.url ? { url: track.url } : {}) });
  }
  for (const show of extras.shows) {
    graph.push({
      '@type': 'Event',
      name: show.title || `${name} live`,
      startDate: show.date,
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      performer: { '@id': `${url}#band` },
      ...(show.place ? { location: { '@type': 'Place', name: show.place } } : {})
    });
  }
  for (const item of extras.merch) {
    graph.push({
      '@type': 'Product',
      name: item.name,
      ...(item.price ? { offers: { '@type': 'Offer', price: item.price, priceCurrency: 'USD', availability: 'https://schema.org/InStock' } } : {})
    });
  }

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(name)} | Official Band Website</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index,follow">
<link rel="canonical" href="${esc(url)}">
<meta property="og:title" content="${esc(name)} | Official Band Website">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:type" content="profile">
<meta property="og:site_name" content="BANDtroductions">
${image ? `<meta property="og:image" content="${esc(image)}">` : ''}
<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">
<meta name="twitter:title" content="${esc(name)} | Official Band Website">
<meta name="twitter:description" content="${esc(desc)}">
${image ? `<meta name="twitter:image" content="${esc(image)}">` : ''}
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })}</script>
<style>
body{margin:0;background:#0b100f;color:#eef4ee;font:16px/1.6 system-ui,sans-serif}
main{width:min(760px,calc(100% - 32px));margin:0 auto;padding:28px 0 48px}
h1{font-size:clamp(2rem,8vw,3.4rem);line-height:1;margin:0 0 12px}
a{color:#c3ec77}
.meta{color:#adb8af}
img{max-width:100%;height:auto;border-radius:12px}
section{margin-top:28px}
</style>
</head>
<body>
<main>
<p class="meta"><a href="${SITE}/">BANDtroductions</a> · VIP website</p>
<h1>${esc(name)}</h1>
<p class="meta">${esc([genre, place].filter(Boolean).join(' · '))}</p>
${image ? `<img src="${esc(image)}" alt="${esc(name)}">` : ''}
${profile.bio ? `<section><h2>About</h2><p>${esc(profile.bio)}</p></section>` : ''}
${members.length ? `<section><h2>Members</h2><p>${esc(members.join(', '))}</p></section>` : ''}
<section><h2>Questions</h2>${faq.map(item => `<h3>${esc(item.q)}</h3><p>${esc(item.a)}</p>`).join('')}</section>
<p><a href="${SITE}/website-pilot.html?id=${encodeURIComponent(profile.id)}">Open the full ${esc(name)} website</a></p>
<p><a href="${SITE}/profile.html?id=${encodeURIComponent(profile.id)}">View the community profile</a></p>
</main>
</body>
</html>
`;
  return { slug, url, html, name, desc };
}

function upsertSitemap(urls) {
  const sitemapPath = path.join(root, 'sitemap.xml');
  let xml = fs.readFileSync(sitemapPath, 'utf8');
  const today = new Date().toISOString().slice(0, 10);
  xml = xml.replace(/<url>\s*<loc>https:\/\/bandtroductions\.com\/website-pilot\.html\?id=[^<]+<\/loc>[\s\S]*?<\/url>\s*/g, '');
  xml = xml.replace(/<url>\s*<loc>https:\/\/bandtroductions\.com\/(?:vip\/)?[a-z0-9-]+\/<\/loc>[\s\S]*?<\/url>\s*/g, '');
  const block = urls.map(url => `  <url>\n    <loc>${url}</loc>\n    <lastmod>${today}</lastmod>\n    <priority>0.9</priority>\n  </url>`).join('\n');
  xml = xml.replace('</urlset>', `${block}\n</urlset>`);
  xml = xml.replace(/<loc>([^<]+)<\/loc>(?!\s*<lastmod>)/g, `<loc>$1</loc>\n    <lastmod>${today}</lastmod>`);
  fs.writeFileSync(sitemapPath, xml);
}

function updateLlms(pages) {
  const llmsPath = path.join(root, 'llms.txt');
  let text = fs.readFileSync(llmsPath, 'utf8');
  text = text.replace(/\n## VIP websites[\s\S]*?(?=\n## |\n$)/, '\n');
  const lines = ['', '## VIP websites', '', 'These official artist websites are the paid BANDtroductions pages. Free community profiles stay on their existing profile pages.', ''];
  for (const page of pages) lines.push(`- [${page.name}](${page.url}): ${page.desc}`);
  fs.writeFileSync(llmsPath, `${text.trim()}\n${lines.join('\n')}\n`);
}

const profiles = await runQuery('profiles');
const posts = await runQuery('posts').catch(() => []);
const stores = await runQuery('merchStores').catch(() => []);
const vip = profiles.filter(profile => {
  const access = websiteMerchAccess(profile, profile.botwComp);
  return profile.published === true && (access === 'paid' || access === 'comp');
});

const pages = [];
for (const profile of vip) {
  const shows = posts.filter(post => post.category === 'show' && (post.websiteProfileId === profile.id || post.authorId === profile.id || post.profileId === profile.id))
    .map(post => ({ title: post.title || post.content, date: post.eventDate || post.showDate || post.event?.date, place: post.venue || post.location || post.event?.venue }))
    .filter(show => show.date);
  const tracks = posts.filter(post => (post.websiteProfileId === profile.id || post.authorId === profile.id) && (post.audioUrl || post.songTitle || post.trackTitle))
    .map(post => ({ title: post.songTitle || post.trackTitle || post.title, url: https(post.audioUrl || post.linkUrl) }))
    .filter(track => track.title);
  const merch = stores.filter(store => store.profileId === profile.id || store.ownerId === profile.id || store.id === profile.id)
    .flatMap(store => Array.isArray(store.products) ? store.products : [])
    .map(product => ({ name: product.name || product.title, price: product.price }))
    .filter(product => product.name);
  const page = renderPage(profile, { shows, tracks, merch });
  const dir = outputDir(page.slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), page.html);
  pages.push(page);
}

fs.mkdirSync(path.join(root, 'vip'), { recursive: true });
fs.writeFileSync(path.join(root, 'vip', 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VIP Artist Websites | BANDtroductions</title>
<meta name="description" content="Official VIP band websites on BANDtroductions.">
<link rel="canonical" href="${SITE}/vip/">
<meta name="robots" content="index,follow">
</head><body style="margin:0;background:#0b100f;color:#eef4ee;font:16px/1.6 system-ui,sans-serif">
<main style="width:min(760px,calc(100% - 32px));margin:0 auto;padding:28px 0">
<h1>VIP artist websites</h1>
<p>Official websites for bands with an active BANDtroductions website plan.</p>
<ul>${pages.map(page => `<li><a href="${page.url}">${esc(page.name)}</a></li>`).join('')}</ul>
</main></body></html>
`);

upsertSitemap([`${SITE}/vip/`, ...pages.map(page => page.url)]);
updateLlms(pages);
console.log(`Wrote ${pages.length} VIP pages`);
for (const page of pages) console.log(page.url);
