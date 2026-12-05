// Per-user unread state lives on messageInboxes/{uid}/items/{conversationId}.
// readAt is the existing last-read timestamp. A row is unread when someone
// else sent the latest message after that timestamp. The unread boolean is
// the same fact, stored so a page can listen to unread items only.

export function stampMs(stamp) {
  if (!stamp) return 0;
  if (typeof stamp.toMillis === 'function') return stamp.toMillis();
  if (typeof stamp.seconds === 'number') return stamp.seconds * 1000;
  return 0;
}

export function inboxItemUnread(row, uid) {
  if (!row || !uid) return false;
  const sender = row.lastSenderId || '';
  if (!sender || sender === uid) return false;
  return stampMs(row.updatedAt) > stampMs(row.readAt);
}
