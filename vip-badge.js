import { websiteMerchAccess } from './botw-comp-access.mjs';

export const VIP_BADGE_PNG = '/assets/vip-profile-badge.png?v=20261211b';
export const VIP_BADGE_WEBP = '/assets/vip-profile-badge.webp?v=20261211b';

const VIP_BADGE_CSS = `
.bt-vip-badge{display:inline-block;width:84px;max-width:100%;margin:0;padding:0;line-height:0;vertical-align:middle;background:transparent!important;border:0!important;box-shadow:none!important}
.bt-vip-badge picture{display:block;margin:0;line-height:0;background:transparent!important}
.profile-card .bt-vip-badge img,
.bt-vip-badge img{
  display:block!important;width:100%!important;height:auto!important;max-height:none!important;
  margin:0!important;padding:0!important;object-fit:contain!important;object-position:center!important;
  background:transparent!important;background-color:transparent!important;border:0!important;
  box-shadow:none!important;filter:none!important;
}
.bt-vip-name-row{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:6px 10px}
.musician-directory .bt-vip-name-row{display:flex;margin:0 10px 8px;align-items:center;justify-content:center}
.musician-directory .bt-vip-name-row h3{margin:0!important;text-align:center}
.bt-vip-badge.is-name{width:64px;flex:none}
.musician-directory .bt-vip-badge.is-name{width:54px}
.profile-name-row .bt-vip-badge.is-name{width:96px}
#main .bt-vip-name-row{width:100%}
#main.website-stage .bt-vip-name-row{justify-content:flex-start}
#main.website-pages .bt-vip-name-row{justify-content:center}
#main .hero .bt-vip-badge.is-hero{position:relative;display:block;width:64px;height:0;margin:0 auto!important;margin-left:auto!important;margin-right:auto!important;left:auto;right:auto;transform:none;overflow:visible;pointer-events:none;text-align:center}
#main .hero .bt-vip-badge.is-hero picture{position:absolute;left:50%;right:auto;bottom:6px;display:block;width:100%;margin:0;transform:translateX(-50%)}
#main .hero .bt-vip-badge.is-hero img{display:block!important;width:100%!important;margin:0 auto!important}
@media(max-width:650px){
  #main.website-pages .hero .bt-vip-badge.is-hero{width:72px}
}
.dashboard-profile-type .bt-vip-badge{display:block;width:72px;margin:6px 0 2px}
@media(max-width:700px){
  .bt-vip-badge.is-name{width:54px}
  .musician-directory .bt-vip-badge.is-name{width:46px}
  .profile-name-row .bt-vip-badge.is-name{width:80px}
  .musician-directory .bt-vip-name-row{margin:0 6px 6px;gap:4px 6px}
  .dashboard-profile-type .bt-vip-badge{width:60px;margin-top:4px}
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
