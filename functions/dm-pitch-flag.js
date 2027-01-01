'use strict';

const { getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const {
  adminNotifyRecipients,
  buildAdminEmail,
  buildBrevoEmailPayload,
  sendBrevoTransactionalEmail
} = require('./admin-notify-email-core');

const REGION = 'us-central1';
const BREVO_API_KEY = defineSecret('BREVO_API_KEY');
const NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000;
const ADMIN_UID = 'PJXufsvdCCgRpfKcLtxPH3jEQN83';

function db() {
  if (!getApps().length) initializeApp();
  return getFirestore();
}

function createdMs(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  return 0;
}

function normalizePitch(text) {
  return String(text || '').toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
}

async function flagAdmin({ uid, name, reason, details }) {
  const firestore = db();
  const noticeId = `dm-pitch_${ADMIN_UID}_${uid}_${reason}`.slice(0, 700);
  await firestore.collection('notifications').doc(noticeId).set({
    recipientId: ADMIN_UID,
    actorId: uid,
    actorName: name || 'New member',
    type: 'dm-pitch',
    message: details,
    linkUrl: 'admin.html',
    relatedId: uid,
    adminNotice: true,
    read: false,
    createdAt: FieldValue.serverTimestamp()
  }, { merge: true });

  let apiKey = '';
  try { apiKey = String(BREVO_API_KEY.value() || '').trim(); } catch (_) { apiKey = ''; }
  if (!apiKey) return;
  const mail = buildAdminEmail({
    kind: 'dm-pitch',
    name: name || 'New member',
    submittedBy: uid,
    details
  });
  await sendBrevoTransactionalEmail({
    apiKey,
    payload: buildBrevoEmailPayload({
      to: adminNotifyRecipients(),
      subject: mail.subject,
      text: mail.text
    })
  });
}

const flagNewAccountPitch = onDocumentCreated({
  document: 'conversations/{conversationId}/messages/{messageId}',
  region: REGION,
  secrets: [BREVO_API_KEY]
}, async event => {
  const message = event.data?.data() || {};
  const senderId = String(message.senderId || '');
  const text = String(message.text || '');
  if (!senderId || !text) return;
  const firestore = db();
  const userSnap = await firestore.collection('users').doc(senderId).get();
  const user = userSnap.exists ? userSnap.data() || {} : {};
  const created = createdMs(user.createdAt);
  if (!created || Date.now() - created >= NEW_ACCOUNT_MS) return;

  const conversationId = event.params.conversationId;
  const conversationSnap = await firestore.collection('conversations').doc(conversationId).get();
  const conversation = conversationSnap.exists ? conversationSnap.data() || {} : {};
  const startedBy = String(conversation.startedBy || '');
  if (startedBy && startedBy !== senderId) return;

  const outreachRef = firestore.collection('dmOutreach').doc(senderId);
  const outreachSnap = await outreachRef.get();
  const outreach = outreachSnap.exists ? outreachSnap.data() || {} : {};
  const startedIds = Array.isArray(outreach.startedIds) ? outreach.startedIds : [];
  const fingerprints = outreach.fingerprints && typeof outreach.fingerprints === 'object' ? outreach.fingerprints : {};
  const otherId = (conversation.participants || []).find(id => id && id !== senderId) || '';
  const fingerprint = normalizePitch(text);
  let reason = '';
  if (otherId && !startedIds.includes(otherId) && startedIds.length >= 2) reason = 'cap';
  if (!reason && fingerprint) {
    for (const [seen, recipientId] of Object.entries(fingerprints)) {
      if (recipientId && recipientId !== otherId && (seen === fingerprint || (fingerprint.length >= 24 && seen.includes(fingerprint)) || (seen.length >= 24 && fingerprint.includes(seen)))) {
        reason = 'duplicate';
        break;
      }
    }
  }

  const nextStarted = otherId && !startedIds.includes(otherId) ? [...startedIds, otherId] : startedIds;
  const nextPrints = fingerprint && otherId ? { ...fingerprints, [fingerprint]: otherId } : fingerprints;
  await outreachRef.set({
    startedIds: nextStarted,
    fingerprints: nextPrints,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  if (!reason) return;
  const name = String(user.displayName || 'New member');
  await flagAdmin({
    uid: senderId,
    name,
    reason,
    details: reason === 'cap'
      ? `${name} tried to start more than 2 private conversations in the first 24 hours.`
      : `${name} sent the same or near-identical private message to more than one member.`
  });
});

module.exports = { flagNewAccountPitch };
