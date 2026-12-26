'use strict';

const nodemailer = require('nodemailer');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { defineSecret } = require('firebase-functions/params');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const {
  ADMIN_EMAIL,
  ADMIN_NOTIFY_SENDER_NAME,
  ALLOWED_KINDS,
  adminNotifyRecipients,
  adminNotifySenderEmail,
  buildBrevoEmailPayload,
  isDuplicateSendError,
  profileSignupPayload,
  sendAdminNotificationWithRetry,
  sendBrevoTransactionalEmail,
  userSignupPayload
} = require('./admin-notify-email-core');

const REGION = 'us-central1';
const BREVO_API_KEY = defineSecret('BREVO_API_KEY');
const LOG_COLLECTION = 'adminEmailLog';

function db() {
  if (!getApps().length) initializeApp();
  return getFirestore();
}

function requireAuth(request) {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in to send this notification.');
  return request.auth.uid;
}

function readSecret(secret) {
  try {
    return String(secret.value() || '').trim();
  } catch (_) {
    return '';
  }
}

function brevoApiKey() {
  return readSecret(BREVO_API_KEY) || String(process.env.BREVO_API_KEY || '').trim();
}

function gmailAppPassword() {
  return String(process.env.ADMIN_NOTIFY_GMAIL_APP_PASSWORD || '').trim();
}

function mailTransport() {
  const pass = gmailAppPassword();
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

async function sendAdminMailMessage({ message, recipients, replyTo }) {
  const apiKey = brevoApiKey();
  if (apiKey) {
    const payload = buildBrevoEmailPayload({
      senderEmail: adminNotifySenderEmail(),
      senderName: ADMIN_NOTIFY_SENDER_NAME,
      to: recipients,
      replyTo,
      subject: message.subject,
      text: message.text
    });
    return sendBrevoTransactionalEmail({ apiKey, payload });
  }

  const transporter = mailTransport();
  const senderEmail = adminNotifySenderEmail();
  await transporter.sendMail({
    from: `"${ADMIN_NOTIFY_SENDER_NAME}" <${senderEmail}>`,
    to: recipients.join(', '),
    replyTo: replyTo || undefined,
    subject: message.subject,
    text: message.text
  });
  return { ok: true, messageId: '' };
}

async function claimSendSlot(idempotencyKey, meta) {
  if (!idempotencyKey) return true;
  const ref = db().collection(LOG_COLLECTION).doc(idempotencyKey);
  try {
    await ref.create({
      ...meta,
      status: 'sending',
      to: meta.to || adminNotifyRecipients(),
      createdAt: FieldValue.serverTimestamp()
    });
    return true;
  } catch (error) {
    if (isDuplicateSendError(error)) return false;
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

async function deleteSendSlot(idempotencyKey) {
  if (!idempotencyKey) return;
  await db().collection(LOG_COLLECTION).doc(idempotencyKey).delete().catch(() => {});
}

async function sendAdminMail(input, { source = 'callable', uid = '' } = {}) {
  return sendAdminNotificationWithRetry(input, {
    source,
    uid,
    claimSendSlot,
    markSendResult,
    deleteSendSlot,
    sendMail: sendAdminMailMessage
  });
}

exports.sendAdminNotificationEmail = onCall(
  {
    region: REGION,
    secrets: [BREVO_API_KEY],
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
      return await sendAdminMail(payload, { source: 'callable', uid });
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
    secrets: [BREVO_API_KEY]
  },
  async event => {
    const uid = event.params.userId;
    const user = event.data?.data() || {};
    try {
      await sendAdminMail(userSignupPayload(uid, user), { source: 'user-created', uid });
    } catch (error) {
      console.error('Signup email on user create failed', uid, error);
    }
  }
);

exports.emailAdminOnNewProfile = onDocumentCreated(
  {
    document: 'profiles/{profileId}',
    region: REGION,
    secrets: [BREVO_API_KEY]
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
      await sendAdminMail(profileSignupPayload(profileId, profile, user), { source: 'profile-created', uid: ownerId });
    } catch (error) {
      console.error('Signup email on profile create failed', profileId, error);
    }
  }
);

exports._private = { sendAdminMail, sendAdminMailMessage, claimSendSlot };
