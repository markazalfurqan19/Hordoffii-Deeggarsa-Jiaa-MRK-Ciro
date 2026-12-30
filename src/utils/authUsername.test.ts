import test from 'node:test';
import assert from 'node:assert/strict';
import {
  USERNAME_EMAIL_DOMAIN,
  emailToProfileUsername,
  formatAccountIdentifier,
  identifierToAuthEmail,
  isSyntheticUsernameEmail,
  normalizeUsername,
  usernameToAuthEmail,
  validateEmailAddress,
  validateUsername,
} from './authUsername';

test('normalizeUsername trims whitespace, removes leading @, and lowercases', () => {
  assert.equal(normalizeUsername('  @Ahmad.Ali '), 'ahmad.ali');
  assert.equal(normalizeUsername('Ustaz_01'), 'ustaz_01');
});

test('validateUsername enforces length, character whitelist, and disallows @', () => {
  assert.deepEqual(validateUsername(''), { valid: false, normalized: '', errorKey: 'empty' });
  assert.deepEqual(validateUsername('ab'), { valid: false, normalized: 'ab', errorKey: 'tooShort' });
  assert.deepEqual(validateUsername('a'.repeat(31)), {
    valid: false,
    normalized: 'a'.repeat(31),
    errorKey: 'tooLong',
  });
  assert.deepEqual(validateUsername('user@gmail.com'), {
    valid: false,
    normalized: 'user@gmail.com',
    errorKey: 'hasAt',
  });
  assert.deepEqual(validateUsername('.badstart'), {
    valid: false,
    normalized: '.badstart',
    errorKey: 'invalidChars',
  });
  assert.deepEqual(validateUsername('bad space'), {
    valid: false,
    normalized: 'bad space',
    errorKey: 'invalidChars',
  });
  assert.deepEqual(validateUsername('ahmad.ali_01'), {
    valid: true,
    normalized: 'ahmad.ali_01',
  });
});

test('usernameToAuthEmail and identifierToAuthEmail map usernames and preserve full emails', () => {
  assert.equal(usernameToAuthEmail('Ahmad.Ali'), `ahmad.ali@${USERNAME_EMAIL_DOMAIN}`);
  assert.equal(identifierToAuthEmail('@Ahmad.Ali'), `ahmad.ali@${USERNAME_EMAIL_DOMAIN}`);
  assert.equal(identifierToAuthEmail('Staff@Gmail.com'), 'staff@gmail.com');
  assert.throws(() => usernameToAuthEmail('x'));
});

test('formatAccountIdentifier renders synthetic username emails as @username and leaves real emails intact', () => {
  assert.equal(isSyntheticUsernameEmail(`ahmad.ali@${USERNAME_EMAIL_DOMAIN}`), true);
  assert.equal(isSyntheticUsernameEmail('ahmad@gmail.com'), false);
  assert.equal(formatAccountIdentifier(`ahmad.ali@${USERNAME_EMAIL_DOMAIN}`), '@ahmad.ali');
  assert.equal(formatAccountIdentifier('ahmad@gmail.com'), 'ahmad@gmail.com');
});

test('validateEmailAddress and emailToProfileUsername validate real emails and reject synthetic domains', () => {
  assert.deepEqual(validateEmailAddress(' Org@AlFurqaan.org '), {
    valid: true,
    normalized: 'org@alfurqaan.org',
  });
  assert.equal(validateEmailAddress(`ahmad@${USERNAME_EMAIL_DOMAIN}`).valid, false);
  assert.equal(validateEmailAddress('invalid-email').valid, false);

  const derived = emailToProfileUsername('Org.Team+01@AlFurqaan.org', 'uid123456');
  assert.equal(validateUsername(derived).valid, true);
  const shortDerived = emailToProfileUsername('a@b.co', 'uid987654');
  assert.equal(validateUsername(shortDerived).valid, true);
});
