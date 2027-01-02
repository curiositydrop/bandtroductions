'use strict';

const ADMIN_EMAIL = 'bandtroductions@gmail.com';
const ADMIN_NOTIFY_EMAILS = Object.freeze([
  'bandtroductions@gmail.com',
  'mbergeron79@gmail.com'
]);
const ADMIN_NOTIFY_SENDER_NAME = 'BANDtroductions';
const BREVO_SMTP_EMAIL_URL = 'https://api.brevo.com/v3/smtp/email';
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
  'station-id',
  'dm-pitch'
]);

function clean(value, max = 500) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function filledRows(pairs) {
  return pairs.filter(([, value]) => clean(value));
}

function uniqueEmails(values = []) {
  const seen = new Set();
  const emails = [];
  for (const value of values) {
    const email = clean(value, 200).toLowerCase();
    if (!email || !email.includes('@') || seen.has(email)) continue;
    seen.add(email);
    emails.push(email);
  }
  return emails;
}

function adminNotifyRecipients(extra = []) {
  return uniqueEmails([...ADMIN_NOTIFY_EMAILS, ...(Array.isArray(extra) ? extra : [extra])]);
}

function adminNotifySenderEmail(env = process.env) {
  const configured = clean(env?.ADMIN_NOTIFY_SENDER_EMAIL, 200).toLowerCase();
  return configured.includes('@') ? configured : ADMIN_EMAIL;
}

function replyToAddress(value) {
  const email = clean(value, 200);
  return /@/.test(email) ? email : '';
}

function buildAdminEmail(input = {}) {
  const kind = ALLOWED_KINDS.has(input.kind) ? input.kind : 'profile';
  const name = clean(input.name || input.band || 'New profile', 120) || 'New profile';
  const to = adminNotifyRecipients();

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
    return { kind, to, subject, text };
  }

  const subject = kind === 'claim'
    ? `BANDtroductions ownership claim: ${name}`
    : kind === 'dm-pitch'
      ? `BANDtroductions new-account message flag: ${name}`
    : kind === 'signup'
      ? `BANDtroductions new account: ${name}`
      : kind === 'radio-sponsor'
        ? `BANDtroductions Radio sponsor request: ${name}`
        : kind === 'audition'
          ? `BANDtroductions Audition Room approval: ${name}`
          : `BANDtroductions profile approval needed: ${name}`;
  const intro = kind === 'claim'
    ? 'A profile ownership claim was submitted.'
    : kind === 'dm-pitch'
      ? 'A new account hit the first-day private-message limit or sent the same pitch to more than one member.'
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

  return { kind, to, subject, text: lines.join('\n') };
}

function buildBrevoEmailPayload({
  senderEmail = adminNotifySenderEmail(),
  senderName = ADMIN_NOTIFY_SENDER_NAME,
  to = adminNotifyRecipients(),
  replyTo = '',
  subject = '',
  text = ''
} = {}) {
  const recipients = uniqueEmails(Array.isArray(to) ? to : String(to || '').split(/[,\s]+/));
  const payload = {
    sender: {
      name: clean(senderName, 80) || ADMIN_NOTIFY_SENDER_NAME,
      email: clean(senderEmail, 200) || ADMIN_EMAIL
    },
    to: recipients.map(email => ({ email })),
    subject: String(subject || ''),
    textContent: String(text || '')
  };
  const reply = replyToAddress(replyTo);
  if (reply) payload.replyTo = { email: reply };
  return payload;
}

async function sendBrevoTransactionalEmail({ apiKey, payload, fetchImpl = globalThis.fetch } = {}) {
  const key = String(apiKey || '').trim();
  if (!key) {
    const error = new Error('Admin notification email is not configured.');
    error.code = 'failed-precondition';
    throw error;
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('Admin notification email transport is unavailable.');
  }
  const response = await fetchImpl(BREVO_SMTP_EMAIL_URL, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'api-key': key,
      'content-type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  const bodyText = await response.text();
  if (!response.ok) {
    const error = new Error(`Brevo send failed (${response.status}): ${String(bodyText || '').slice(0, 200)}`);
    error.code = 'unavailable';
    error.status = response.status;
    throw error;
  }
  let data = {};
  try {
    data = bodyText ? JSON.parse(bodyText) : {};
  } catch (_) {
    data = {};
  }
  return { ok: true, messageId: data.messageId || data.messageIds?.[0] || '' };
}

function isDuplicateSendError(error) {
  return error?.code === 6 || error?.code === 'already-exists';
}

async function deliverAdminNotification(input, {
  source = 'callable',
  uid = '',
  claimSendSlot,
  markSendResult,
  deleteSendSlot,
  sendMail
} = {}) {
  const message = buildAdminEmail(input);
  const recipients = adminNotifyRecipients(message.to);
  const idempotencyKey = String(input.idempotencyKey || '').trim().slice(0, 180);
  const claimed = await claimSendSlot(idempotencyKey, {
    kind: message.kind,
    source,
    uid,
    subject: message.subject,
    to: recipients
  });
  if (!claimed) return { ok: true, duplicate: true, to: recipients };

  try {
    const result = await sendMail({
      message,
      recipients,
      replyTo: replyToAddress(input.submittedBy)
    });
    await markSendResult(idempotencyKey, { status: 'sent', detail: 'ok', to: recipients });
    return { ok: true, duplicate: false, to: recipients, messageId: result?.messageId || '' };
  } catch (error) {
    await markSendResult(idempotencyKey, {
      status: 'failed',
      detail: String(error?.message || error).slice(0, 240),
      to: recipients
    });
    if (idempotencyKey) await deleteSendSlot(idempotencyKey);
    throw error;
  }
}

async function sendAdminNotificationWithRetry(input, options, { retryDelayMs = 800 } = {}) {
  try {
    return await deliverAdminNotification(input, options);
  } catch (firstError) {
    await new Promise(resolve => setTimeout(resolve, retryDelayMs));
    try {
      return await deliverAdminNotification(input, options);
    } catch (secondError) {
      secondError.cause = firstError;
      throw secondError;
    }
  }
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
  ADMIN_NOTIFY_EMAILS,
  ADMIN_NOTIFY_SENDER_NAME,
  BREVO_SMTP_EMAIL_URL,
  ALLOWED_KINDS,
  uniqueEmails,
  adminNotifyRecipients,
  adminNotifySenderEmail,
  replyToAddress,
  buildAdminEmail,
  buildBrevoEmailPayload,
  sendBrevoTransactionalEmail,
  isDuplicateSendError,
  deliverAdminNotification,
  sendAdminNotificationWithRetry,
  signupIdempotencyKey,
  profileSignupPayload,
  userSignupPayload
};
