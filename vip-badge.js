import { websiteMerchAccess } from './botw-comp-access.mjs';

export const VIP_BADGE_PNG = 'assets/vip-profile-badge.png';
export const VIP_BADGE_WEBP = 'assets/vip-profile-badge.webp';

const VIP_BADGE_CSS = `
.bt-vip-badge{display:inline-block;width:168px;max-width:46%;margin:0;padding:0;line-height:0;vertical-align:middle;background:none;border:0}
.bt-vip-badge picture,.bt-vip-badge img{display:block;width:100%;height:auto}
.bt-vip-badge img{filter:drop-shadow(0 6px 12px rgba(0,0,0,.42))}
.bt-vip-badge.is-cover{position:absolute;left:14px;bottom:14px;z-index:2;width:min(176px,42%)}
.profile-card:has(> .bt-vip-badge.is-card),.band-card:has(> .bt-vip-badge.is-card){position:relative}
.bt-vip-badge.is-card{position:absolute;top:8px;left:8px;z-index:2;width:min(112px,46%);pointer-events:none}
.bt-vip-badge.is-site{display:block;width:min(220px,54vw);margin:14px 0 6px}
.bt-vip-badge.is-inline,.bt-vip-badge.is-compact{display:block;width:92px;max-width:100%;margin:6px 0 2px}
@media(max-width:700px){
  .bt-vip-badge.is-cover{left:8px;bottom:8px;width:min(128px,40%)}
  .bt-vip-badge.is-card{top:5px;left:5px;width:min(84px,48%)}
  .dashboard-profile-type .bt-vip-badge{width:72px;margin-top:4px}
}
`;

export function isVipProfile(profile, comp) {
  if (!profile) return false;
  const access = websiteMerchAccess(profile, comp ?? profile.botwComp ?? null);
  return access === 'paid' || access === 'comp';
}

export function ensureVipBadgeStyles() {
  if (typeof document === 'undefined' || document.getElementById('bt-vip-badge-style')) return;
  const style = document.createElement('style');
  style.id = 'bt-vip-badge-style';
  style.textContent = VIP_BADGE_CSS;
  document.head.appendChild(style);
}

export function vipBadgeClass({ compact = false, variant = '' } = {}) {
  return ['bt-vip-badge', compact ? 'is-compact' : '', variant ? `is-${variant}` : ''].filter(Boolean).join(' ');
}

function badgePictureMarkup() {
  return `<picture><source srcset="${VIP_BADGE_WEBP}" type="image/webp"><img src="${VIP_BADGE_PNG}" alt="VIP Profile" width="400" height="387" decoding="async"></picture>`;
}

export function vipBadgeMarkup(options = {}) {
  ensureVipBadgeStyles();
  return `<span class="${vipBadgeClass(options)}" title="VIP Profile">${badgePictureMarkup()}</span>`;
}

export function createVipBadge(options = {}) {
  ensureVipBadgeStyles();
  const badge = document.createElement('span');
  badge.className = vipBadgeClass(options);
  badge.title = 'VIP Profile';
  badge.innerHTML = badgePictureMarkup();
  return badge;
}

export function placeVipBadge(parent, options = {}) {
  if (!parent || parent.querySelector(':scope > .bt-vip-badge')) return;
  parent.appendChild(createVipBadge(options));
}
