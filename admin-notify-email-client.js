import { app, auth } from './firebase-dev.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-functions.js';

export const ADMIN_EMAIL = 'bandtroductions@gmail.com';

export async function deliverAdminEmail(payload = {}) {
  if (typeof globalThis.__deliverAdminEmail === 'function') {
    return globalThis.__deliverAdminEmail(payload);
  }
  if (!auth.currentUser) {
    throw new Error('Sign in to send the admin notification email.');
  }
  const callable = httpsCallable(getFunctions(app, 'us-central1'), 'sendAdminNotificationEmail');
  const result = await callable(payload);
  if (!result?.data?.ok) {
    throw new Error(result?.data?.detail || 'The admin notification email could not be sent.');
  }
  return result.data;
}
