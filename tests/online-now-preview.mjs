/**
 * Online Now preview checks. Run under the Firestore and Auth emulators:
 *   firebase emulators:exec --project bandtroductions-dev --only auth,firestore \
 *     "node tests/online-now-preview.mjs"
 * Does not deploy rules.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp as ClientTimestamp
} from 'firebase/firestore';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rulesPath = path.join(root, 'firestore-rules/firestore.botw-cheers.rules');
const rules = readFileSync(rulesPath, 'utf8');
const projectId = process.env.GCLOUD_PROJECT || 'bandtroductions-dev';
const artifacts = '/opt/cursor/artifacts';
const email = 'nightowls@example.com';
const password = 'test-pass-123';

const failures = [];
function check(condition, message) {
  if (condition) {
    console.log('ok', message);
    return;
  }
  failures.push(message);
  console.error('FAIL', message);
}

function validCard(uid, extra = {}) {
  return {
    displayName: 'Night Owls',
    avatarUrl: 'https://example.com/night.png',
    accountType: 'band',
    profileHref: `profile.html?id=${uid}`,
    lastActiveAt: serverTimestamp(),
    ...extra
  };
}

async function runRules() {
  const testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules, host: '127.0.0.1', port: 8080 }
  });
  await testEnv.clearFirestore();
  const member = testEnv.authenticatedContext('member1', {
    email: 'member1@example.com',
    email_verified: true
  });
  const other = testEnv.authenticatedContext('member2', {
    email: 'member2@example.com',
    email_verified: true
  });
  const guest = testEnv.unauthenticatedContext();
  const anon = testEnv.authenticatedContext('anonuser', {
    provider_id: 'anonymous',
    firebase: { sign_in_provider: 'anonymous' }
  });
  const admin = testEnv.authenticatedContext('PJXufsvdCCgRpfKcLtxPH3jEQN83', {
    email: 'mbergeron79@gmail.com',
    email_verified: false
  });
  const memberDb = member.firestore();
  const card = doc(memberDb, 'presence/member1');

  await assertSucceeds(setDoc(card, validCard('member1')));
  await assertSucceeds(getDoc(doc(guest.firestore(), 'presence/member1')));
  await assertSucceeds(getDocs(query(collection(guest.firestore(), 'presence'), orderBy('lastActiveAt', 'desc'), limit(8))));
  await assertFails(setDoc(doc(guest.firestore(), 'presence/guest1'), validCard('guest1')));
  await assertFails(setDoc(doc(anon.firestore(), 'presence/anonuser'), validCard('anonuser')));
  await assertFails(setDoc(doc(other.firestore(), 'presence/member1'), validCard('member1')));
  await assertFails(deleteDoc(doc(other.firestore(), 'presence/member1')));
  await assertFails(setDoc(card, validCard('member1', { email: 'member1@example.com' })));
  await assertFails(setDoc(card, validCard('member1', { profileHref: 'profile.html?id=member2' })));
  await assertFails(setDoc(card, validCard('member1', { accountType: 'admin' })));
  await assertFails(setDoc(card, validCard('member1', { avatarUrl: 'javascript:alert(1)' })));
  await assertFails(setDoc(card, validCard('member1', { avatarUrl: 'http://example.com/a.png' })));
  await assertFails(setDoc(card, validCard('member1', { displayName: 'x'.repeat(81) })));
  await assertFails(setDoc(card, validCard('member1', { lastActiveAt: ClientTimestamp.fromDate(new Date()) })));
  await assertSucceeds(setDoc(card, validCard('member1', { displayName: 'Night Owls Live', avatarUrl: '' })));
  await assertSucceeds(deleteDoc(doc(admin.firestore(), 'presence/member1')));
  await assertSucceeds(setDoc(doc(memberDb, 'users/member1'), {
    lastActiveAt: serverTimestamp(),
    isOnline: true
  }, { merge: true }));
  await assertFails(getDoc(doc(guest.firestore(), 'users/member1')));
  await testEnv.clearFirestore();
  await testEnv.cleanup();
  console.log('ok rules');
}

function startSite() {
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.json': 'application/json',
    '.ico': 'image/x-icon'
  };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(url.pathname);
      if (pathname.endsWith('/')) pathname += 'index.html';
      const file = path.normalize(path.join(root, pathname));
      if (!file.startsWith(root)) {
        res.writeHead(403);
        res.end();
        return;
      }
      const body = await readFile(file);
      res.writeHead(200, {
        'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function patchedFirebaseDev() {
  const source = readFileSync(path.join(root, 'firebase-dev.js'), 'utf8');
  return source.replace(
    'export { app, auth, db, storage };',
    `import { connectAuthEmulator } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";
import { connectFirestoreEmulator } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
connectFirestoreEmulator(db, "127.0.0.1", 8080);
export { app, auth, db, storage };`
  );
}

function trackErrors(page, bucket) {
  page.on('console', message => {
    if (message.type() === 'error') bucket.push(message.text());
  });
  page.on('pageerror', error => bucket.push(String(error)));
}

async function attachEmulators(page, firebaseDev) {
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (request.url().includes('/firebase-dev.js')) {
      request.respond({
        status: 200,
        contentType: 'text/javascript; charset=utf-8',
        body: firebaseDev
      });
      return;
    }
    request.continue().catch(() => {});
  });
}

async function createAuthUser() {
  const signUp = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  const created = await signUp.json();
  if (!created.localId) throw new Error(`Auth emulator sign-up failed: ${JSON.stringify(created)}`);
  const updated = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:update?key=fake', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: created.idToken, displayName: 'Night Owls', returnSecureToken: true })
  });
  if (!updated.ok) throw new Error(`Auth emulator profile update failed: ${updated.status}`);
  return created.localId;
}

async function seedProfiles(uid) {
  initializeApp({ projectId });
  const db = getFirestore();
  await db.doc(`profiles/${uid}`).set({
    ownerId: uid,
    accountType: 'fan',
    displayName: 'Night Owls',
    published: true,
    approvalStatus: 'approved',
    bio: 'Late sets and local rooms.'
  });
  await db.doc('profiles/riverlights').set({
    ownerId: 'riverlights',
    accountType: 'musician',
    displayName: 'River Lights',
    published: true,
    approvalStatus: 'approved',
    bio: 'Guitar, vocals, and Tuesday residencies.'
  });
  const now = Timestamp.fromDate(new Date());
  const stale = Timestamp.fromDate(new Date(Date.now() - 2 * 60 * 60 * 1000));
  await db.doc('presence/riverlights').set({
    displayName: 'River Lights',
    avatarUrl: '',
    accountType: 'musician',
    profileHref: 'profile.html?id=riverlights',
    lastActiveAt: now
  });
  await db.doc('presence/staleact01').set({
    displayName: 'Stale Act',
    avatarUrl: '',
    accountType: 'band',
    profileHref: 'profile.html?id=staleact01',
    lastActiveAt: stale
  });
}

async function waitForOnline(page, uid) {
  const deadline = Date.now() + 15000;
  let last = null;
  while (Date.now() < deadline) {
    last = await onlineCards(page);
    const night = last.cards.find(card => card.name === 'Night Owls');
    const river = last.cards.some(card => card.name === 'River Lights');
    const stale = last.cards.some(card => card.name === 'Stale Act');
    if (night && river && !stale && night.href.includes(`id=${encodeURIComponent(uid)}`)) return last;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`Online Now did not settle: ${JSON.stringify(last)}`);
}

async function onlineCards(page) {
  return page.evaluate(() => {
    const panel = [...document.querySelectorAll('aside.left .panel')].find(item => item.querySelector('h3')?.textContent.trim() === 'Online Now');
    const cards = [...(panel?.querySelectorAll('.online-card') || [])].map(card => ({
      name: card.querySelector('.online-label')?.textContent || '',
      href: card.getAttribute('href') || '',
      label: card.getAttribute('aria-label') || '',
      tag: card.tagName
    }));
    return { hidden: Boolean(panel?.hidden), cards };
  });
}

async function shot(page, file, { hover = false } = {}) {
  let panel = null;
  let text = '';
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (panel) await panel.dispose();
    panel = await page.evaluateHandle(() => {
      const found = [...document.querySelectorAll('aside.left .panel')].find(item => item.querySelector('h3')?.textContent.trim() === 'Online Now');
      found?.scrollIntoView({ block: 'center', inline: 'nearest' });
      return found || null;
    });
    const element = panel.asElement();
    if (!element) continue;
    text = await element.evaluate(node => node.innerText.replace(/\s+/g, ' ').trim().slice(0, 180));
    if (/online now/i.test(text) && text.includes('Night Owls') && text.includes('River Lights')) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const element = panel?.asElement();
  if (!element || !text.includes('Night Owls') || !text.includes('River Lights')) {
    throw new Error(`Screenshot target is not the Online Now box: ${text}`);
  }
  console.log('SHOT', file, text);
  if (hover) {
    const card = await element.$('.online-card');
    await card.hover();
  }
  await element.screenshot({ path: path.join(artifacts, file), captureBeyondViewport: true });
  await panel.dispose();
}

async function runBrowser(uid) {
  mkdirSync(artifacts, { recursive: true });
  const server = await startSite();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const firebaseDev = patchedFirebaseDev();
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });
  const memberErrors = [];
  const guestErrors = [];
  try {
    const member = await browser.newPage();
    trackErrors(member, memberErrors);
    await attachEmulators(member, firebaseDev);
    await member.setViewport({ width: 1280, height: 900 });
    await member.goto(`${origin}/index.html`, { waitUntil: 'load', timeout: 30000 });
    await member.waitForFunction(() => !document.documentElement.classList.contains('bt-home-booting'));
    const signedIn = await member.evaluate(async (userEmail, userPassword) => {
      const { auth } = await import('/firebase-dev.js');
      const { signInWithEmailAndPassword } = await import('https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js');
      const cred = await signInWithEmailAndPassword(auth, userEmail, userPassword);
      return cred.user.uid;
    }, email, password);
    check(signedIn === uid, 'signed-in uid matches the auth emulator user');
    await member.waitForFunction(name => {
      return [...document.querySelectorAll('.online-card .online-label')].some(label => label.textContent === name);
    }, { timeout: 20000 }, 'Night Owls');
    const memberBox = await onlineCards(member);
    const own = memberBox.cards.find(card => card.name === 'Night Owls');
    check(Boolean(own), 'signed-in member sees their Online Now card');
    check(own?.href === `profile.html?id=${encodeURIComponent(uid)}`, 'member card links to profile.html?id=<uid>');
    const presence = await member.evaluate(async userId => {
      const { db } = await import('/firebase-dev.js');
      const { doc, getDoc } = await import('https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js');
      const snap = await getDoc(doc(db, 'presence', userId));
      if (!snap.exists()) return null;
      const data = snap.data();
      return {
        keys: Object.keys(data).sort(),
        displayName: data.displayName,
        avatarUrl: data.avatarUrl,
        accountType: data.accountType,
        profileHref: data.profileHref,
        hasTimestamp: Boolean(data.lastActiveAt?.toDate)
      };
    }, uid);
    check(Boolean(presence), 'presence doc was written by the signed-in page');
    check(JSON.stringify(presence?.keys) === JSON.stringify(['accountType', 'avatarUrl', 'displayName', 'lastActiveAt', 'profileHref']), 'presence doc has only the public fields');
    check(presence?.displayName === 'Night Owls', 'presence displayName comes from the profile');
    check(presence?.accountType === 'fan', 'presence accountType comes from the profile');
    check(presence?.profileHref === `profile.html?id=${uid}`, 'presence profileHref targets this member');
    check(presence?.avatarUrl === '', 'non-https avatars are not published');
    check(presence?.hasTimestamp === true, 'presence lastActiveAt is a timestamp');

    const guest = await browser.newPage();
    trackErrors(guest, guestErrors);
    await attachEmulators(guest, firebaseDev);
    await guest.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });
    await guest.goto(`${origin}/index.html`, { waitUntil: 'load', timeout: 30000 });
    await guest.waitForFunction(() => !document.documentElement.classList.contains('bt-home-booting'));
    const guestBox = await waitForOnline(guest, uid);
    check(guestBox.hidden === false, 'guest can see the Online Now box');
    check(guestBox.cards.some(card => card.name === 'Night Owls' && card.href.includes(`id=${encodeURIComponent(uid)}`)), 'guest card opens the member profile');
    check(guestBox.cards.some(card => card.name === 'River Lights' && card.href === 'profile.html?id=riverlights'), 'guest sees another recent member');
    check(!guestBox.cards.some(card => card.name === 'Stale Act'), 'people quiet for more than 10 minutes stay out of the box');
    check(guestBox.cards.every(card => card.tag === 'A' && card.label.startsWith('Open ')), 'every card is a named link');
    const focused = await guest.evaluate(() => {
      const card = document.querySelector('.online-card');
      card.focus({ focusVisible: true });
      return document.activeElement === card;
    });
    check(focused, 'a card can take keyboard focus');
    await waitForOnline(guest, uid);
    await shot(guest, 'online-now-desktop.png');
    await shot(guest, 'online-now-desktop-hover.png', { hover: true });
    await guest.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await waitForOnline(guest, uid);
    await shot(guest, 'online-now-phone.png');
    await guest.setViewport({ width: 1280, height: 900 });
    const write = await guest.evaluate(async () => {
      const { db } = await import('/firebase-dev.js');
      const { doc, setDoc, serverTimestamp } = await import('https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js');
      try {
        await setDoc(doc(db, 'presence', 'guestblocked'), {
          displayName: 'Guest',
          avatarUrl: '',
          accountType: 'fan',
          profileHref: 'profile.html?id=guestblocked',
          lastActiveAt: serverTimestamp()
        });
        return 'ok';
      } catch (error) {
        return error.code || String(error);
      }
    });
    check(write === 'permission-denied', 'guest cannot write presence');
    await Promise.all([
      guest.waitForNavigation({ waitUntil: 'load', timeout: 30000 }),
      guest.evaluate(() => {
        const card = [...document.querySelectorAll('.online-card')].find(el => el.getAttribute('aria-label') === "Open Night Owls's profile");
        if (!card) throw new Error('Night Owls card is missing');
        card.click();
      })
    ]);
    const landed = new URL(guest.url());
    check(landed.pathname.endsWith('/profile.html'), 'click opens profile.html');
    check(landed.searchParams.get('id') === uid, 'click opens profile.html?id=<uid>');
    await guest.waitForFunction(name => document.getElementById('profile-name')?.textContent === name, { timeout: 15000 }, 'Night Owls');
    check(true, 'profile page shows Night Owls');
  } finally {
    if (memberErrors.length || guestErrors.length) {
      console.log('member console errors:', memberErrors);
      console.log('guest console errors:', guestErrors);
    }
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
  check(memberErrors.length === 0, `signed-in page has 0 console errors${memberErrors.length ? `: ${memberErrors.join(' | ')}` : ''}`);
  check(guestErrors.length === 0, `guest page has 0 console errors${guestErrors.length ? `: ${guestErrors.join(' | ')}` : ''}`);
}

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Start this under the Firestore emulator. Rules were not deployed.');
  process.exit(1);
}

await runRules();
const uid = await createAuthUser();
await seedProfiles(uid);
await runBrowser(uid);
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nAll Online Now checks passed');
