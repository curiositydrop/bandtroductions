import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAccountType, resolveSetupAccountType } from '../profile-setup-account-type.js';

test('normalizeAccountType accepts only known types and ignores case/space', () => {
  assert.equal(normalizeAccountType('musician'), 'musician');
  assert.equal(normalizeAccountType('Band'), 'band');
  assert.equal(normalizeAccountType(' FAN '), 'fan');
  assert.equal(normalizeAccountType('venue'), 'venue');
  assert.equal(normalizeAccountType(''), '');
  assert.equal(normalizeAccountType(undefined), '');
  assert.equal(normalizeAccountType('member'), '');
  assert.equal(normalizeAccountType('Musician '), 'musician');
});

test('claim-then-setup with only a users doc uses that type (musician, band, fan)', () => {
  for (const type of ['musician', 'band', 'fan']) {
    const result = resolveSetupAccountType(undefined, type);
    assert.deepEqual(result, { ok: true, accountType: type, reason: '', message: '' });
  }
});

test('existing matching profile and users types stay that type', () => {
  const result = resolveSetupAccountType('musician', 'musician');
  assert.equal(result.ok, true);
  assert.equal(result.accountType, 'musician');
});

test('does not default to fan when no type has been read yet', () => {
  const result = resolveSetupAccountType('', '');
  assert.equal(result.ok, false);
  assert.equal(result.accountType, '');
  assert.equal(result.reason, 'unknown');
  assert.match(result.message, /couldn't confirm your profile type/i);
});

test('blocks save when the profile type and users doc disagree', () => {
  const result = resolveSetupAccountType('fan', 'musician');
  assert.equal(result.ok, false);
  assert.equal(result.accountType, '');
  assert.equal(result.reason, 'mismatch');
  assert.match(result.message, /don't match/i);
});

test('a profile-only type is used when the users doc has none', () => {
  const result = resolveSetupAccountType('venue', '');
  assert.equal(result.ok, true);
  assert.equal(result.accountType, 'venue');
});
