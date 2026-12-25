import { auth, db } from './firebase-dev.js';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js';
import { collection, getDocs, query, where } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';
import { applyClaimEmailLink, CLAIM_EMAIL_LABEL, currentLegacyPage } from './legacy-profile-claim-mailto.js';

const VENUE_PAGES = new Set([
  'school-street-coffeehouse.html',
  'champions.html',
  'watts-hall-community-arts.html',
  'crystal-listening-room.html'
]);

const SKIP_PAGES = new Set([
  'dashboard.html',
  'profile.html',
  'band-profile.html',
  'musician-profile.html',
  'profile-template.html',
  'profile-setup.html',
  'profile-pending.html',
  'claim-profile.html',
  'claim-existing-profile.html'
]);

function pageFile() {
  const raw = (location.pathname.replace(/\/+$/, '') || '/').split('/').pop() || '';
  if (!raw) return '';
  return raw.endsWith('.html') ? raw : `${raw}.html`;
}

function isLegacyProfilePage() {
  const page = pageFile();
  if (!page || SKIP_PAGES.has(page)) return false;
  if (VENUE_PAGES.has(page)) return true;
  return Boolean(
    document.body.classList.contains('new-band-profile-page') &&
    document.querySelector('main.new-band-profile .profile-action-card, main.new-band-profile .profile-side-card')
  );
}

function profileName() {
  const selectors = [
    '#band-name',
    '#musician-name',
    '#venue-name',
    '.profile-action-card h1',
    '.band-hero h1',
    'main h1',
    'h1'
  ];
  for (const selector of selectors) {
    const text = document.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  return document.title.replace(/\s*\|\s*BANDtroductions.*$/i, '').trim() || 'Existing Profile';
}

function ensureStyles() {
  if (document.getElementById('legacy-claim-email-styles')) return;
  const style = document.createElement('style');
  style.id = 'legacy-claim-email-styles';
  style.textContent = `
    .legacy-claim-card{
      background:linear-gradient(145deg,#151515,#222);
      border:1px solid rgba(255,255,255,0.10);
      border-radius:18px;
      padding:22px;
      box-shadow:0 10px 28px rgba(0,0,0,0.35);
      margin:18px auto;
      max-width:1100px;
      text-align:center;
    }
    .legacy-claim-card h3{
      margin:0 0 10px;
      font-size:23px;
    }
    .legacy-claim-card p{
      margin:0 0 16px;
      color:#ddd;
      font-size:18px;
      line-height:1.7;
    }
    .legacy-claim-card .profile-action{
      box-sizing:border-box;
      width:min(100%,380px);
      max-width:100%;
      min-height:44px;
      white-space:normal;
      text-align:center;
      line-height:1.3;
    }
    @media (max-width:640px){
      .legacy-claim-card{
        margin:14px 10px 18px;
        padding:18px 16px;
      }
      .legacy-claim-card h3{font-size:20px}
      .legacy-claim-card p{font-size:16px}
      .legacy-claim-card .profile-action{width:100%}
    }
  `;
  document.head.appendChild(style);
}

function existingClaimCard() {
  return document.querySelector('.legacy-claim-card, a.legacy-claim-email, a[href*="claim-profile.html"]')?.closest('section, .profile-side-card, .legacy-claim-card')
    || document.querySelector('.legacy-claim-card');
}

function fillClaimCard(card, name, page) {
  card.classList.add('legacy-claim-card');
  let heading = card.querySelector('h3');
  if (!heading) {
    heading = document.createElement('h3');
    card.prepend(heading);
  }
  heading.textContent = 'Is this your profile?';

  let copy = card.querySelector('p');
  if (!copy) {
    copy = document.createElement('p');
    heading.after(copy);
  }
  copy.textContent = 'Email BANDtroductions to claim this listing. We verify ownership before transferring the profile.';

  let link = card.querySelector('a.profile-action, a.legacy-claim-email, a[href*="claim-profile.html"]');
  if (!link) {
    link = document.createElement('a');
    card.appendChild(link);
  }
  link.className = 'profile-action support-action legacy-claim-email';
  applyClaimEmailLink(link, { name, page });
}

function insertClaimCard(name, page) {
  const existing = existingClaimCard();
  if (existing) {
    fillClaimCard(existing, name, page);
    return existing;
  }

  const card = document.createElement('section');
  fillClaimCard(card, name, page);

  const actionCard = document.querySelector('.profile-action-card');
  if (actionCard?.parentElement) {
    actionCard.after(card);
    return card;
  }

  const venueMain = document.querySelector('.band-main');
  if (venueMain) {
    venueMain.appendChild(card);
    return card;
  }

  const main = document.querySelector('main') || document.body;
  main.appendChild(card);
  return card;
}

function pageKeys(raw) {
  const value = String(raw || '').trim();
  if (!value) return [];
  const keys = new Set([value, value.toLowerCase()]);
  try {
    const url = new URL(value, location.href);
    keys.add(url.pathname.replace(/^\//, ''));
    keys.add((url.pathname.split('/').pop() || '').toLowerCase());
  } catch {}
  return [...keys].filter(Boolean);
}

async function claimStatus(page) {
  const user = await new Promise(resolve => {
    const stop = onAuthStateChanged(auth, next => {
      stop();
      resolve(next || null);
    });
  });
  if (!user) return 'unclaimed';

  const keys = new Set(pageKeys(page));
  try {
    const [profilesSnap, claimsSnap] = await Promise.all([
      getDocs(query(collection(db, 'profiles'), where('published', '==', true))),
      getDocs(collection(db, 'profileClaims'))
    ]);

    let pending = false;
    claimsSnap.forEach(docSnap => {
      const claim = docSnap.data();
      if (claim.status !== 'pending' || !claim.legacyPage) return;
      if (pageKeys(claim.legacyPage).some(key => keys.has(key) || keys.has(key.toLowerCase()))) pending = true;
    });

    let claimed = false;
    profilesSnap.forEach(docSnap => {
      const profile = docSnap.data();
      if (!profile.claimedLegacyProfile || !profile.legacyPage) return;
      if (pageKeys(profile.legacyPage).some(key => keys.has(key) || keys.has(key.toLowerCase()))) claimed = true;
    });

    if (claimed) return 'claimed';
    if (pending) return 'pending';
  } catch (error) {
    console.warn('Could not load legacy profile claim status:', error);
  }
  return 'unclaimed';
}

function showStatus(card, status) {
  if (!card) return;
  if (status === 'claimed') {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  if (status !== 'pending') return;
  const copy = card.querySelector('p');
  if (copy) copy.textContent = 'An ownership request for this profile is already waiting for BANDtroductions review. You can still email us if you need help.';
}

async function install() {
  if (!isLegacyProfilePage()) return;
  ensureStyles();
  const name = profileName();
  const page = currentLegacyPage() || pageFile();
  const card = insertClaimCard(name, page);
  const status = await claimStatus(page);
  showStatus(card, status);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    install().catch(error => console.warn('Could not add the profile claim email button:', error));
  }, { once: true });
} else {
  install().catch(error => console.warn('Could not add the profile claim email button:', error));
}

export { CLAIM_EMAIL_LABEL };
