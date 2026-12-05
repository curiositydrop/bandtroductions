import './pwa-notifications.js?v=3';

function apply(count){
  window.BANDtroductionsNotifications?.setBadge(Number(count)||0);
}

apply(window.__btUnreadMessages||0);
window.addEventListener('bt:message-unread-count', event => apply(event.detail?.count));
