'use strict';

const ADMIN_EMAIL = 'bandtroductions@gmail.com';
const ADMIN_REVIEW_URL = 'https://bandtroductions.com/admin.html';
const AUDITION_REVIEW_URL = 'https://bandtroductions.com/admin-auditions.html';
const BTV_REVIEW_URL = 'https://bandtroductions.com/btv.html#btv-admin';
const BTV_TYPE_LABELS = { video: 'Music Video', interview: 'Band Interview', live: 'Live Set' };
const ALLOWED_KINDS = new Set([
  'signup',
  'profile',
  'claim',
  'audition',
  'radio-sponsor',
  'btv',
  'radio-song',
  'station-id'
]);

function clean(value, max = 500) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function filledRows(pairs) {
  return pairs.filter(([, value]) => clean(value));
}

function buildAdminEmail(input = {}) {
  const kind = ALLOWED_KINDS.has(input.kind) ? input.kind : 'profile';
  const name = clean(input.name || input.band || 'New profile', 120) || 'New profile';

  if (kind === 'btv' || kind === 'radio-song' || kind === 'station-id') {
    const isBtv = kind === 'btv';
    const isStationId = kind === 'station-id';
    const band = clean(input.band || name, 120) || 'New submission';
    const title = clean(input.title, 160);
    const subject = isBtv
      ? `BANDtroductions BTV approval needed: ${band}`
      : isStationId
        ? `BANDtroductions station ID approval needed: ${[band, title].filter(Boolean).join(' - ')}`
        : `BANDtroductions radio song approval needed: ${band} - ${title}`;
    const intro = isBtv
      ? 'A new BTV video is waiting for approval.'
      : isStationId
        ? 'A new radio station ID is waiting for approval.'
        : 'A new radio song is waiting for approval.';
    const typeLabel = BTV_TYPE_LABELS[input.btvType || input.type] || clean(input.type, 80);
    const rows = filledRows(isBtv
      ? [['Band', band], ['Title', title], ['Type', typeLabel], ['Video link', input.videoUrl || input.videoLink], ['Submitter email', input.submitterEmail]]
      : isStationId
        ? [['Band', band], ['Title', title], ['Type', typeLabel || 'Station ID'], ['Submitter email', input.submitterEmail || input.submitter]]
        : [['Band', band], ['Title', title], ['Genre', input.genre], ['Submitter', input.submitter]]);
    const text = [
      intro,
      '',
      ...rows.map(([label, value]) => `${label}: ${clean(value, 500)}`),
      '',
      `Review BANDtroductions admin: ${isBtv ? BTV_REVIEW_URL : ADMIN_REVIEW_URL}`
    ].filter(Boolean).join('\n');
    return { kind, to: ADMIN_EMAIL, subject, text };
  }

  const subject = kind === 'claim'
    ? `BANDtroductions ownership claim: ${name}`
    : kind === 'signup'
      ? `BANDtroductions new account: ${name}`
      : kind === 'radio-sponsor'
        ? `BANDtroductions Radio sponsor request: ${name}`
        : kind === 'audition'
          ? `BANDtroductions Audition Room approval: ${name}`
          : `BANDtroductions profile approval needed: ${name}`;
  const intro = kind === 'claim'
    ? 'A profile ownership claim was submitted.'
    : kind === 'signup'
      ? 'A new BANDtroductions account was created.'
      : kind === 'radio-sponsor'
        ? 'A new BANDtroductions Radio sponsorship request was submitted.'
        : kind === 'audition'
          ? 'A new Audition Room listing is waiting for approval.'
          : 'A new profile is waiting for approval.';
  const heardAbout = clean(input.heardAbout, 80);
  const heardAboutOther = clean(input.heardAboutOther, 120);
  const lines = [
    intro,
    '',
    `Name: ${name}`,
    input.accountType ? `Account type: ${clean(input.accountType, 40)}` : '',
    input.submittedBy ? `Submitted by: ${clean(input.submittedBy, 200)}` : '',
    input.details ? `Details: ${clean(input.details, 800)}` : '',
    heardAbout ? `How they heard about us: ${heardAbout}` : '',
    heardAbout === 'Other' && heardAboutOther ? `More detail: ${heardAboutOther}` : '',
    '',
    `Review BANDtroductions admin: ${kind === 'audition' ? AUDITION_REVIEW_URL : ADMIN_REVIEW_URL}`
  ].filter(Boolean);

  return { kind, to: ADMIN_EMAIL, subject, text: lines.join('\n') };
}

function signupIdempotencyKey(uid) {
  return `signup-${clean(uid, 128)}`;
}

function profileSignupPayload(profileId, profile = {}, user = {}) {
  const accountType = clean(profile.accountType || user.accountType, 40);
  const displayName = clean(profile.displayName || user.displayName || 'New profile', 120) || 'New profile';
  const location = clean(profile.location || user.location, 200);
  return {
    kind: 'signup',
    name: displayName,
    accountType,
    submittedBy: clean(user.email, 200),
    details: `New ${accountType || 'member'} profile created${location ? ` from ${location}` : ''}. User ID: ${profileId}`,
    heardAbout: user.heardAbout || profile.heardAbout || '',
    heardAboutOther: user.heardAboutOther || profile.heardAboutOther || '',
    idempotencyKey: signupIdempotencyKey(profile.ownerId || profileId)
  };
}

function userSignupPayload(uid, user = {}) {
  const accountType = clean(user.accountType, 40);
  const displayName = clean(user.displayName || 'New profile', 120) || 'New profile';
  return {
    kind: 'signup',
    name: displayName,
    accountType,
    submittedBy: clean(user.email, 200),
    details: `New ${accountType || 'member'} account created. User ID: ${uid}`,
    heardAbout: user.heardAbout || '',
    heardAboutOther: user.heardAboutOther || '',
    idempotencyKey: signupIdempotencyKey(uid)
  };
}

module.exports = {
  ADMIN_EMAIL,
  ALLOWED_KINDS,
  buildAdminEmail,
  signupIdempotencyKey,
  profileSignupPayload,
  userSignupPayload
};
