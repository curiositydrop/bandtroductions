export const CLAIM_CONTACT_EMAIL = 'bandtroductions@gmail.com';
export const CLAIM_EMAIL_LABEL = 'Is this your profile? Email us';

export function cleanProfileName(name = '') {
  return String(name || '').replace(/\s+/g, ' ').trim() || 'Existing Profile';
}

export function currentLegacyPage() {
  const path = globalThis.location?.pathname;
  if (!path) return '';
  const page = (path.replace(/\/+$/, '') || '/').split('/').pop() || '';
  if (!page || page === 'claim-profile.html' || page === 'claim-profile') return '';
  return page.endsWith('.html') ? page : `${page}.html`;
}

export function profilePageUrl(page = '') {
  const file = String(page || currentLegacyPage()).trim();
  if (!file) return '';
  try {
    return new URL(file, 'https://bandtroductions.com/').href;
  } catch {
    return file;
  }
}

export function buildClaimEmailBody({ name = '', page = '' } = {}) {
  const profileName = cleanProfileName(name);
  const pageUrl = profilePageUrl(page);
  return [
    'Hello BANDtroductions,',
    '',
    'I am the owner of this profile and would like to claim it.',
    '',
    `Profile name: ${profileName}`,
    pageUrl ? `Profile page: ${pageUrl}` : '',
    '',
    'My role / connection to this profile:',
    '',
    'How you can verify ownership (official social page, website, booking contact, or another detail only the owner would know):',
    '',
    'Thank you.'
  ].filter((line, index, lines) => line !== '' || lines[index - 1] !== '').join('\n');
}

export function buildClaimMailto({ name = '', page = '' } = {}) {
  const profileName = cleanProfileName(name);
  const subject = `Claim BANDtroductions Profile: ${profileName}`;
  const body = buildClaimEmailBody({ name: profileName, page });
  return `mailto:${CLAIM_CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function applyClaimEmailLink(link, { name = '', page = '' } = {}) {
  if (!link) return;
  link.href = buildClaimMailto({ name, page });
  link.textContent = CLAIM_EMAIL_LABEL;
  link.setAttribute('aria-label', `${CLAIM_EMAIL_LABEL} for ${cleanProfileName(name)}`);
}
