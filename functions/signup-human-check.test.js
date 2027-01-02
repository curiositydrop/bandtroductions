'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('signup human check keeps the official Turnstile test secret and a short minimum form time', () => {
  const source = fs.readFileSync(path.join(__dirname, 'signup-human-check.js'), 'utf8');
  assert.equal(source.includes("1x0000000000000000000000000000000AA"), true);
  assert.equal(source.includes('const MIN_FORM_MS = 3000'), true);
  assert.equal(source.includes('https://challenges.cloudflare.com/turnstile/v0/siteverify'), true);
  assert.equal(source.includes('bandtroductions.com'), true);
  assert.equal(source.includes('request.data?.hostname'), true);
  assert.equal(source.includes('verified.hostname'), true);
  assert.equal(source.includes('isProductionHost(originHost) || isProductionHost(clientHost)'), true);
});
