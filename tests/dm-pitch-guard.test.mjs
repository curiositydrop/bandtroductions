import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NEW_ACCOUNT_DM_CAP,
  evaluateNewConversation,
  evaluateOutboundPitch,
  isNewAccount,
  nearIdenticalPitch
} from '../dm-pitch-guard.js';

const now = Date.parse('2027-01-01T12:00:00Z');
const fresh = new Date(now - 2 * 60 * 60 * 1000).toISOString();
const old = new Date(now - 48 * 60 * 60 * 1000).toISOString();

test('only accounts younger than 24 hours are treated as new', () => {
  assert.equal(isNewAccount(fresh, now), true);
  assert.equal(isNewAccount(old, now), false);
  assert.equal(NEW_ACCOUNT_DM_CAP, 2);
});

test('new accounts can start two conversations and replies stay open', () => {
  assert.equal(evaluateNewConversation({ createdAt: fresh, startedIds: ['a'], recipientId: 'b', now }).ok, true);
  assert.equal(evaluateNewConversation({ createdAt: fresh, startedIds: ['a', 'b'], recipientId: 'c', now }).reason, 'cap');
  assert.equal(evaluateNewConversation({ createdAt: fresh, startedIds: ['a', 'b'], recipientId: 'c', conversationExists: true, now }).ok, true);
  assert.equal(evaluateNewConversation({ createdAt: old, startedIds: ['a', 'b', 'c'], recipientId: 'd', now }).ok, true);
});

test('near-identical pitches to a second member are blocked for new accounts only', () => {
  const fingerprints = { 'hello buy my seo package today please': 'member-1' };
  assert.equal(nearIdenticalPitch('Hello, buy my SEO package today please!', 'hello buy my seo package today please'), true);
  assert.equal(evaluateOutboundPitch({
    createdAt: fresh,
    fingerprints,
    recipientId: 'member-2',
    text: 'Hello, buy my SEO package today please!',
    startedBySelf: true,
    now
  }).reason, 'duplicate');
  assert.equal(evaluateOutboundPitch({
    createdAt: fresh,
    fingerprints,
    recipientId: 'member-2',
    text: 'Hello, buy my SEO package today please!',
    startedBySelf: false,
    now
  }).ok, true);
  assert.equal(evaluateOutboundPitch({
    createdAt: old,
    fingerprints,
    recipientId: 'member-2',
    text: 'Hello, buy my SEO package today please!',
    startedBySelf: true,
    now
  }).ok, true);
});
