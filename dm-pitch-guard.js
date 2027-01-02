// First-day DM limits for brand-new accounts. Existing members and replies are unrestricted.
export const NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000;
export const NEW_ACCOUNT_DM_CAP = 2;
export const PITCH_CAP_NOTE = 'New accounts can start 2 private conversations in the first day. You can still reply when someone messages you. BANDtroductions was notified.';
export const PITCH_DUPLICATE_NOTE = 'That looks like the same message you already sent to someone else. New accounts cannot send the same pitch to more than one member. BANDtroductions was notified.';

export function accountCreatedMs(createdAt) {
  if (!createdAt) return 0;
  if (typeof createdAt.toMillis === 'function') return createdAt.toMillis();
  if (typeof createdAt.seconds === 'number') return createdAt.seconds * 1000;
  const parsed = Date.parse(createdAt);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isNewAccount(createdAt, now = Date.now()) {
  const created = accountCreatedMs(createdAt);
  return created > 0 && now - created < NEW_ACCOUNT_MS;
}

export function normalizePitch(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function pitchFingerprint(text) {
  return normalizePitch(text).slice(0, 240);
}

export function nearIdenticalPitch(a, b) {
  const left = normalizePitch(a);
  const right = normalizePitch(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  return shorter.length >= 24 && longer.includes(shorter);
}

export function evaluateNewConversation({ createdAt, startedIds = [], recipientId, conversationExists = false, now = Date.now() } = {}) {
  if (conversationExists || !isNewAccount(createdAt, now)) return { ok: true, reason: '' };
  const started = [...new Set((startedIds || []).filter(Boolean))];
  if (started.includes(recipientId)) return { ok: true, reason: '' };
  if (started.length >= NEW_ACCOUNT_DM_CAP) return { ok: false, reason: 'cap', note: PITCH_CAP_NOTE };
  return { ok: true, reason: '' };
}

export function evaluateOutboundPitch({ createdAt, fingerprints = {}, recipientId, text, startedBySelf = true, now = Date.now() } = {}) {
  if (!startedBySelf || !isNewAccount(createdAt, now)) return { ok: true, reason: '' };
  const fingerprint = pitchFingerprint(text);
  if (!fingerprint) return { ok: true, reason: '' };
  for (const [seen, otherId] of Object.entries(fingerprints || {})) {
    if (otherId && otherId !== recipientId && nearIdenticalPitch(seen, fingerprint)) {
      return { ok: false, reason: 'duplicate', note: PITCH_DUPLICATE_NOTE };
    }
  }
  return { ok: true, reason: '', fingerprint };
}
