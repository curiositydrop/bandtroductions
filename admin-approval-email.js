export async function sendAdminApprovalEmail(payload = {}) {
  try {
    const deliver = typeof globalThis.__deliverAdminEmail === 'function'
      ? globalThis.__deliverAdminEmail
      : (await import('./admin-notify-email-client.js?v=1')).deliverAdminEmail;
    const result = await deliver(payload);
    return result?.ok !== false;
  } catch (error) {
    console.warn('Admin notification email could not be sent:', error);
    return false;
  }
}
