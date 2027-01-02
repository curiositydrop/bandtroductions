import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMMUNITY_RULES_PROMO_LINE,
  MIN_FORM_MS,
  NO_PROMO_CHECKBOX_TEXT,
  SPONSOR_PAGE_URL,
  SPONSOR_POINTER_TEXT,
  TURNSTILE_SITE_KEY,
  TURNSTILE_TEST_SITE_KEY,
  formElapsedMs,
  honeypotFilled,
  isSignupPreviewHost,
  turnstileSiteKey,
  usingTurnstileTestKey
} from '../bt-signup-guard.js';
import { looksLikeOffTopicPromo } from '../welcome-profile-guard.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('preview hosts use the official Turnstile test site key', () => {
  assert.equal(TURNSTILE_TEST_SITE_KEY, '1x00000000000000000000BB');
  assert.equal(isSignupPreviewHost('localhost'), true);
  assert.equal(isSignupPreviewHost('cursor-signup-spam-guard.bandtroductions-fix1-preview.pages.dev'), true);
  assert.equal(isSignupPreviewHost('bandtroductions.com'), false);
  assert.equal(turnstileSiteKey('bandtroductions-fix1-preview.pages.dev'), TURNSTILE_TEST_SITE_KEY);
  assert.equal(usingTurnstileTestKey('127.0.0.1'), true);
  assert.equal(TURNSTILE_SITE_KEY, '0x4AAAAAAHNWxAMFyBIic0RX');
  assert.equal(turnstileSiteKey('bandtroductions.com'), TURNSTILE_SITE_KEY);
  assert.equal(turnstileSiteKey('www.bandtroductions.com'), TURNSTILE_SITE_KEY);
  assert.equal(usingTurnstileTestKey('bandtroductions.com'), false);
});

test('honeypot and minimum time helpers catch instant bot submits', () => {
  assert.equal(honeypotFilled(''), false);
  assert.equal(honeypotFilled('  https://spam.example  '), true);
  assert.equal(formElapsedMs(Date.now() - 500), 500);
  assert.equal(MIN_FORM_MS, 3000);
});

test('signup page requires the no-promo checkbox and sponsor pointer', () => {
  const signup = read('signup.html');
  assert.equal(signup.includes(NO_PROMO_CHECKBOX_TEXT), true);
  assert.equal(signup.includes('Become a BANDtroductions sponsor'), true);
  assert.equal(SPONSOR_POINTER_TEXT.includes('Become a BANDtroductions sponsor'), true);
  assert.equal(signup.includes(SPONSOR_PAGE_URL), true);
  assert.equal(signup.includes('id="no-business-promo"'), true);
  assert.equal(signup.includes('id="claim-no-business-promo"'), true);
  assert.equal(signup.includes('verifySignupHuman'), true);
  assert.equal(signup.includes('company_website'), true);
  assert.equal(signup.includes('noBusinessPromoAccepted: true'), true);
  assert.equal(signup.split('noBusinessPromoAccepted: true').length - 1, 2);
  assert.equal(read('signup-human-check.js').includes('hostname'), true);
});

test('community rules copy includes the no-promo line and sponsor pointer', () => {
  assert.match(COMMUNITY_RULES_PROMO_LINE, /not a place to promote a business or services/);
  assert.match(COMMUNITY_RULES_PROMO_LINE, /Become a BANDtroductions sponsor/);
  assert.equal(read('faq.html').includes(COMMUNITY_RULES_PROMO_LINE), true);
  const signup = read('signup.html');
  assert.equal(signup.includes('signup-rules-note'), false);
  assert.equal(signup.split('Become a BANDtroductions sponsor').length - 1, 2);
  assert.equal(signup.includes(NO_PROMO_CHECKBOX_TEXT), true);
});

test('legacy create-profile page no longer posts to FormSubmit', () => {
  const legacy = read('create-profile.html');
  assert.equal(/formsubmit\.co/i.test(legacy), false);
  assert.equal(legacy.includes('legacy-signup-redirect.js'), true);
  assert.equal(read('_redirects').includes('/create-profile.html'), true);
});

test('off-topic calculator profiles skip the automatic welcome post', () => {
  assert.equal(looksLikeOffTopicPromo({
    displayName: 'baclcalculator',
    bio: 'Free online calculator',
    website: 'https://baclcalculator.example',
    mediaLink: ''
  }), true);
  assert.equal(looksLikeOffTopicPromo({
    displayName: 'Ascent To Power',
    bio: 'Maine metal band playing original songs and loud weekend shows.',
    website: 'https://ascenttopower.example',
    mediaLink: 'https://youtube.com/watch?v=abc'
  }), false);
});
