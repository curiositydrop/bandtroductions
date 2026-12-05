import { auth, db } from './firebase-dev.js';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js';
import { collection, getDocs, onSnapshot, query, setDoc, where } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';
import { inboxItemUnread } from './message-unread.js';

if (!window.__btMessageAlertsStarted) {
  window.__btMessageAlertsStarted = true;

  const style = document.createElement('style');
  style.id = 'bt-message-alerts-style';
  style.textContent = `
    .bt-unread-badge{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#25c7c1;color:#041312;font-size:11px;font-weight:900;line-height:1;font-style:normal}
    .bt-unread-badge[hidden]{display:none!important}
    #messages-link{display:flex;align-items:center;justify-content:space-between;gap:6px}
    #bt-message-toast{position:fixed;z-index:1100;right:12px;bottom:12px;display:flex;align-items:center;gap:8px;max-width:min(360px,calc(100vw - 24px));padding:10px 10px 10px 14px;border:1px solid #25c7c1;border-radius:10px;background:#071414;box-shadow:0 10px 28px rgba(0,0,0,.55),0 0 16px rgba(37,199,193,.18);color:#eafffe;font-family:Arial,Helvetica,sans-serif}
    #bt-message-toast a{color:#eafffe;font-weight:800;text-decoration:none;line-height:1.35}
    #bt-message-toast a:hover,#bt-message-toast a:focus-visible{text-decoration:underline}
    #bt-message-toast button{flex:none;width:28px;height:28px;border:0;border-radius:6px;background:transparent;color:#25c7c1;font-size:20px;font-weight:700;line-height:1;cursor:pointer}
    @media(max-width:650px){
      .bt-unread-badge{min-width:14px;height:14px;padding:0 4px;font-size:9px}
      #bt-global-header-component .bt-messages-nav .bt-unread-badge{min-width:16px;height:16px;font-size:10px}
      #bt-message-toast{right:8px;bottom:8px;padding:8px 8px 8px 12px}
    }
  `;
  document.head.appendChild(style);

  let unreadCount = 0;
  let stopListener = null;
  let generation = 0;
  let toastTimer = 0;

  function paint(count) {
    unreadCount = Math.max(0, Number(count) || 0);
    window.__btUnreadMessages = unreadCount;
    ensureMenuBadge();
    const label = unreadCount > 99 ? '99+' : String(unreadCount);
    document.querySelectorAll('[data-bt-unread-badge]').forEach(badge => {
      badge.textContent = label;
      badge.hidden = unreadCount === 0;
    });
    const described = unreadCount ? `Messages, ${unreadCount} unread` : 'Messages';
    document.getElementById('bt-header-messages')?.setAttribute('aria-label', described);
    const profileMessages = document.getElementById('bt-profile-messages');
    if (profileMessages) profileMessages.hidden = unreadCount === 0;
    const menu = document.getElementById('messages-link');
    if (menu) {
      menu.title = described;
      menu.setAttribute('aria-label', described);
    }
    window.dispatchEvent(new CustomEvent('bt:message-unread-count', { detail: { count: unreadCount } }));
  }

  function ensureMenuBadge() {
    const link = document.getElementById('messages-link');
    if (!link || link.querySelector('[data-bt-unread-badge]')) return;
    const badge = document.createElement('span');
    badge.className = 'bt-unread-badge';
    badge.dataset.btUnreadBadge = '';
    badge.hidden = true;
    badge.textContent = '0';
    link.appendChild(badge);
  }

  window.btPaintUnread = () => paint(unreadCount);

  function clearToast() {
    clearTimeout(toastTimer);
    document.getElementById('bt-message-toast')?.remove();
  }

  function showToast(row) {
    const name = String(row.profileName || 'a member').replace(/\s+/g, ' ').trim().slice(0, 80) || 'a member';
    const profileId = row.profileId || row.otherUid || '';
    let toast = document.getElementById('bt-message-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'bt-message-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    toast.replaceChildren();
    const link = document.createElement('a');
    link.href = profileId ? `messages.html?to=${encodeURIComponent(profileId)}` : 'messages.html';
    link.textContent = `New message from ${name}`;
    const close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss new message alert');
    close.textContent = '×';
    close.addEventListener('click', () => clearToast());
    toast.append(link, close);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(clearToast, 20000);
  }

  async function backfillUnread(uid) {
    const snap = await getDocs(collection(db, 'messageInboxes', uid, 'items'));
    const writes = [];
    snap.forEach(item => {
      const row = item.data() || {};
      const should = inboxItemUnread(row, uid);
      if (row.unread === should) return;
      writes.push(setDoc(item.ref, {
        ownerId: uid,
        conversationId: row.conversationId || item.id,
        unread: should
      }, { merge: true }).catch(error => {
        console.warn('Could not refresh an unread marker.', error);
      }));
    });
    await Promise.all(writes);
  }

  function watchUnread(user, gen) {
    let primed = false;
    stopListener = onSnapshot(
      query(collection(db, 'messageInboxes', user.uid, 'items'), where('unread', '==', true)),
      snap => {
        if (gen !== generation) return;
        paint(snap.size);
        if (!primed) {
          primed = true;
          window.__btMessageAlertsReady = true;
          return;
        }
        snap.docChanges().forEach(change => {
          if (change.type === 'removed') return;
          const row = change.doc.data() || {};
          if (!row.lastSenderId || row.lastSenderId === user.uid) return;
          if (window.__btOpenConversationId && window.__btOpenConversationId === change.doc.id) return;
          showToast(row);
        });
      },
      error => {
        console.warn('Unread message alerts unavailable.', error);
        if (gen !== generation) return;
        paint(0);
        window.__btMessageAlertsReady = true;
      }
    );
  }

  onAuthStateChanged(auth, async user => {
    const gen = ++generation;
    if (stopListener) {
      stopListener();
      stopListener = null;
    }
    clearToast();
    window.__btMessageAlertsReady = false;
    if (!user) {
      paint(0);
      window.__btMessageAlertsReady = true;
      return;
    }
    try {
      await backfillUnread(user.uid);
    } catch (error) {
      console.warn('Unread markers could not be refreshed.', error);
    }
    if (gen !== generation) return;
    watchUnread(user, gen);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => paint(unreadCount), { once: true });
  }
}
