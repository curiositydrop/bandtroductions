'use strict';

const nodemailer = require('nodemailer');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { defineSecret } = require('firebase-functions/params');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const {
  ADMIN_EMAIL,
  ALLOWED_KINDS,
  buildAdminEmail,
  profileSignupPayload,
  userSignupPayload
} = require('./admin-notify-email-core');

const REGION = 'us-central1';
const GMAIL_APP_PASSWORD = defineSecret('ADMIN_NOTIFY_GMAIL_APP_PASSWORD');
const LOG_COLLECTION = 'adminEmailLog';

function db() {
  if (!getApps().length) initializeApp();
  return getFirestore();
}

function requireAuth(request) {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in to send this notification.');
  return request.auth.uid;
}

function mailTransport() {
  const pass = GMAIL_APP_PASSWORD.value();
  if (!pass) {
    const error = new Error('Admin notification email is not configured.');
    error.code = 'failed-precondition';
    throw error;
  }
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: ADMIN_EMAIL, pass }
  });
}

async function claimSendSlot(idempotencyKey, meta) {
  if (!idempotencyKey) return true;
  const ref = db().collection(LOG_COLLECTION).doc(idempotencyKey);
  try {
    await ref.create({
      ...meta,
      status: 'sending',
      to: ADMIN_EMAIL,
      createdAt: FieldValue.serverTimestamp()
    });
    return true;
  } catch (error) {
    if (error?.code === 6 || error?.code === 'already-exists') return false;
    throw error;
  }
}

async function markSendResult(idempotencyKey, patch) {
  if (!idempotencyKey) return;
  await db().collection(LOG_COLLECTION).doc(idempotencyKey).set({
    ...patch,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true }).catch(() => {});
}

async function sendAdminMail(input, { source = 'callable', uid = '' } = {}) {
  const message = buildAdminEmail(input);
  const idempotencyKey = String(input.idempotencyKey || '').trim().slice(0, 180);
  const claimed = await claimSendSlot(idempotencyKey, {
    kind: message.kind,
    source,
    uid,
    subject: message.subject
  });
  if (!claimed) return { ok: true, duplicate: true, to: ADMIN_EMAIL };

  try {
    const transporter = mailTransport();
    await transporter.sendMail({
      from: `"BANDtroductions" <${ADMIN_EMAIL}>`,
      to: ADMIN_EMAIL,
      replyTo: input.submittedBy && /@/.test(input.submittedBy) ? String(input.submittedBy).slice(0, 200) : undefined,
      subject: message.subject,
      text: message.text
    });
    await markSendResult(idempotencyKey, { status: 'sent', detail: 'ok' });
    return { ok: true, duplicate: false, to: ADMIN_EMAIL };
  } catch (error) {
    await markSendResult(idempotencyKey, {
      status: 'failed',
      detail: String(error?.message || error).slice(0, 240)
    });
    if (idempotencyKey) {
      await db().collection(LOG_COLLECTION).doc(idempotencyKey).delete().catch(() => {});
    }
    throw error;
  }
}

async function sendWithRetry(input, options) {
  try {
    return await sendAdminMail(input, options);
  } catch (firstError) {
    await new Promise(resolve => setTimeout(resolve, 800));
    try {
      return await sendAdminMail(input, options);
    } catch (secondError) {
      secondError.cause = firstError;
      throw secondError;
    }
  }
}

exports.sendAdminNotificationEmail = onCall(
  {
    region: REGION,
    secrets: [GMAIL_APP_PASSWORD],
    maxInstances: 10
  },
  async request => {
    const uid = requireAuth(request);
    const data = request.data && typeof request.data === 'object' ? request.data : {};
    const kind = ALLOWED_KINDS.has(data.kind) ? data.kind : '';
    if (!kind) throw new HttpsError('invalid-argument', 'Unknown notification type.');

    const payload = { ...data, kind };
    if (kind === 'signup') {
      payload.idempotencyKey = payload.idempotencyKey || `signup-${uid}`;
      payload.submittedBy = payload.submittedBy || request.auth.token?.email || '';
    }

    try {
      return await sendWithRetry(payload, { source: 'callable', uid });
    } catch (error) {
      console.error('Admin notification email failed', kind, uid, error);
      throw new HttpsError('unavailable', 'The admin notification email could not be sent.');
    }
  }
);

exports.emailAdminOnNewUser = onDocumentCreated(
  {
    document: 'users/{userId}',
    region: REGION,
    secrets: [GMAIL_APP_PASSWORD]
  },
  async event => {
    const uid = event.params.userId;
    const user = event.data?.data() || {};
    try {
      await sendWithRetry(userSignupPayload(uid, user), { source: 'user-created', uid });
    } catch (error) {
      console.error('Signup email on user create failed', uid, error);
    }
  }
);

exports.emailAdminOnNewProfile = onDocumentCreated(
  {
    document: 'profiles/{profileId}',
    region: REGION,
    secrets: [GMAIL_APP_PASSWORD]
  },
  async event => {
    const profileId = event.params.profileId;
    const profile = event.data?.data() || {};
    const ownerId = String(profile.ownerId || profileId);
    let user = {};
    try {
      const snap = await db().collection('users').doc(ownerId).get();
      if (snap.exists) user = snap.data() || {};
    } catch (error) {
      console.warn('Could not load user for signup email', ownerId, error);
    }
    try {
      await sendWithRetry(profileSignupPayload(profileId, profile, user), { source: 'profile-created', uid: ownerId });
    } catch (error) {
      console.error('Signup email on profile create failed', profileId, error);
    }
  }
);

exports._private = { sendAdminMail, sendWithRetry };
