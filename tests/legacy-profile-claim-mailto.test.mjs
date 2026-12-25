import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLAIM_CONTACT_EMAIL,
  CLAIM_EMAIL_LABEL,
  buildClaimEmailBody,
  buildClaimMailto,
  cleanProfileName
} from '../legacy-profile-claim-mailto.js';

test('claim email uses the official BANDtroductions contact address', () => {
  assert.equal(CLAIM_CONTACT_EMAIL, 'bandtroductions@gmail.com');
  assert.equal(CLAIM_EMAIL_LABEL, 'Is this your profile? Email us');
});

test('mailto subject and body identify the profile being claimed', () => {
  const href = buildClaimMailto({ name: 'Burning Time', page: 'burning-time.html' });
  assert.match(href, /^mailto:bandtroductions@gmail\.com\?/);
  const url = new URL(href);
  assert.equal(url.searchParams.get('subject'), 'Claim BANDtroductions Profile: Burning Time');
  const body = url.searchParams.get('body');
  assert.match(body, /Profile name: Burning Time/);
  assert.match(body, /Profile page: https:\/\/bandtroductions.com\/burning-time.html/);
  assert.match(body, /verify ownership/i);
});

test('blank profile names fall back to a readable default', () => {
  assert.equal(cleanProfileName('   '), 'Existing Profile');
  assert.match(buildClaimEmailBody({ name: '' }), /Profile name: Existing Profile/);
});
