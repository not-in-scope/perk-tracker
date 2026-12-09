import test from 'node:test';
import assert from 'node:assert/strict';
import { anniversaryOk, tokenOk } from '../site/lib/validate.js';

test('tokenOk accepts printable ASCII without spaces', () => {
  assert.equal(tokenOk('ghp_abcDEF0123456789'), true);
  assert.equal(tokenOk('github_pat_11AAAA_bb-cc.dd~!'), true);
});

test('tokenOk rejects empty, spaced, control and non-ASCII values', () => {
  for (const bad of ['', ' ', 'ghp abc', 'ghp_abc\n', '\tghp_abc', 'ghp_abcé', 'ghp_✓', 'ghp_abc\x7f']) {
    assert.equal(tokenOk(bad), false, JSON.stringify(bad));
  }
});

test('tokenOk rejects values that are not strings', () => {
  for (const bad of [null, undefined, 12345, {}, ['ghp_abc']]) {
    assert.equal(tokenOk(bad), false);
  }
});

test('anniversaryOk accepts real month-day pairs', () => {
  for (const good of ['01-01', '01-31', '02-28', '02-29', '04-30', '09-01', '12-31']) {
    assert.equal(anniversaryOk(good), true, good);
  }
});

test('anniversaryOk rejects days the month does not have', () => {
  for (const bad of ['02-30', '02-31', '04-31', '06-31', '09-31', '11-31', '01-32', '01-00']) {
    assert.equal(anniversaryOk(bad), false, bad);
  }
});

test('anniversaryOk rejects months that do not exist', () => {
  for (const bad of ['00-10', '13-01', '99-99']) {
    assert.equal(anniversaryOk(bad), false, bad);
  }
});

test('anniversaryOk rejects other shapes', () => {
  for (const bad of ['', '9-1', '09-1', '9-01', '0901', '09/01', ' 09-01', '09-01 ', '09-01\n', '2026-09-01', 'ab-cd', null, undefined, 901]) {
    assert.equal(anniversaryOk(bad), false, JSON.stringify(bad));
  }
});
