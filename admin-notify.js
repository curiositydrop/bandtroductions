import { db } from './firebase-dev.js';
import { doc, getDoc, serverTimestamp, setDoc } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';
import { ADMIN_UID } from './admin-access.js';
import { deliverAdminNotices } from './admin-notify-core.mjs';

export {
  signupNoticeMessage,
  songNoticeMessage,
  btvNoticeMessage,
  collageNoticeMessage,
  describeAdminNoticeFailure
} from './admin-notify-core.mjs';

async function listAdmins() {
  // Members cannot query profiles by isAdmin (list rules require published == true
  // or ownership). Read the known published admin profile by id instead.
  const snap = await getDoc(doc(db, 'profiles', ADMIN_UID));
  if (snap.exists()) return [{ id: snap.id, ...(snap.data() || {}) }];
  return [{ id: ADMIN_UID, ownerId: ADMIN_UID }];
}

async function writeNotice(id, data) {
  // Do not getDoc the notice first. Notification reads are limited to the
  // recipient or admin, so a missing-doc existence check is denied and was
  // blocking the create that rules already allow.
  const ref = doc(db, 'notifications', id);
  await setDoc(ref, {
    ...data,
    read: false,
    createdAt: serverTimestamp()
  });
  return { created: true };
}

export async function notifySiteAdmins(input) {
  const timeout = new Promise(resolve => setTimeout(() => resolve({
    ok: false,
    code: 'timeout',
    message: 'The in-site admin notice did not finish in time.',
    recipients: [],
    written: [],
    failed: [],
    created: 0
  }), 8000));
  try {
    return await Promise.race([
      deliverAdminNotices({ listAdmins, writeNotice }, input),
      timeout
    ]);
  } catch (error) {
    const code = error?.code === 'permission-denied' ? 'permission-denied' : (error?.code || 'unknown');
    return {
      ok: false,
      code,
      message: code === 'permission-denied'
        ? 'The in-site admin notice was blocked by database permissions.'
        : 'The in-site admin notice could not be saved.',
      recipients: [],
      written: [],
      failed: [],
      created: 0
    };
  }
}
