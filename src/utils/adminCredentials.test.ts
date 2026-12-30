import assert from 'node:assert/strict';
import test from 'node:test';
import type { AdminRole } from '../types';
import {
  buildAdminLoginInviteMessage,
  buildAdminLoginUrl,
  buildAdminShareLinks,
  deduplicateAdminsByEmail,
  generateSecureAdminPassword,
  resolveAdminAccountInput,
} from './adminCredentials';

test('generateSecureAdminPassword produces strong varied passwords of requested length', () => {
  const pw1 = generateSecureAdminPassword(12);
  const pw2 = generateSecureAdminPassword(14);

  assert.equal(pw1.length, 12);
  assert.equal(pw2.length, 14);
  assert.notEqual(pw1, pw2);
  assert.match(pw1, /[A-Z]/);
  assert.match(pw1, /[a-z]/);
  assert.match(pw1, /[0-9]/);
  assert.match(pw1, /[!@#$%*\-_]/);
});

test('resolveAdminAccountInput resolves real emails and usernames accurately', () => {
  const emailRes = resolveAdminAccountInput('  Staff.One@Gmail.COM ');
  assert.equal(emailRes.valid, true);
  assert.equal(emailRes.isSyntheticUsername, false);
  assert.equal(emailRes.authEmail, 'staff.one@gmail.com');
  assert.equal(emailRes.displayIdentifier, 'staff.one@gmail.com');

  const userRes = resolveAdminAccountInput('@ahmed.admin');
  assert.equal(userRes.valid, true);
  assert.equal(userRes.isSyntheticUsername, true);
  assert.equal(userRes.authEmail, 'ahmed.admin@users.alfurqaan.local');
  assert.equal(userRes.displayIdentifier, '@ahmed.admin');

  const badEmail = resolveAdminAccountInput('bad@invalid');
  assert.equal(badEmail.valid, false);
  assert.equal(badEmail.errorKey, 'invalid_email');

  const badUser = resolveAdminAccountInput('ab');
  assert.equal(badUser.valid, false);
  assert.equal(badUser.errorKey, 'invalid_username');
});

test('buildAdminLoginUrl appends login hint without any password parameter', () => {
  const url = buildAdminLoginUrl('https://example.com/', 'admin@gmail.com');
  assert.equal(url, 'https://example.com/?login=admin%40gmail.com');
  assert.ok(!url.toLowerCase().includes('password'));
});

test('buildAdminLoginInviteMessage formats Oromo (using Fi, not &) and English invites cleanly', () => {
  const omWithPw = buildAdminLoginInviteMessage({
    lang: 'om',
    centerName: 'Al-Furqaan',
    loginUrl: 'https://example.com/?login=%40ahmed.admin',
    identifier: '@ahmed.admin',
    password: 'Strong!Password9',
    roleLabel: 'Admin',
    displayName: 'Ahmed',
    isSyntheticUsername: true,
  });
  assert.ok(omWithPw.includes('Ahmed'));
  assert.ok(omWithPw.includes('@ahmed.admin'));
  assert.ok(omWithPw.includes('Strong!Password9'));
  assert.ok(!omWithPw.includes('&'));
  assert.ok(omWithPw.includes(' Fi '));

  const enWithoutPw = buildAdminLoginInviteMessage({
    lang: 'en',
    centerName: 'Al-Furqaan',
    loginUrl: 'https://example.com/?login=staff%40gmail.com',
    identifier: 'staff@gmail.com',
    roleLabel: 'Finance Officer',
  });
  assert.ok(!enWithoutPw.includes('Password:'));
  assert.ok(enWithoutPw.includes('staff@gmail.com'));
});

test('buildAdminShareLinks creates encoded WhatsApp, Telegram, and SMS URLs', () => {
  const links = buildAdminShareLinks('Hello Admin', 'https://example.com');
  assert.ok(links.whatsappUrl.startsWith('https://wa.me/?text='));
  assert.ok(links.telegramUrl.startsWith('https://t.me/share/url?url='));
  assert.ok(links.smsUrl.startsWith('sms:?body='));
});

test('deduplicateAdminsByEmail merges companion uid docs preferring email-keyed entry', () => {
  const rows: AdminRole[] = [
    {
      id: 'uid_abc123',
      email: 'staff@gmail.com',
      role: 'admin',
      grantedBy: 'owner@gmail.com',
      grantedAt: '2026-12-18T10:00:00Z',
    },
    {
      id: 'staff@gmail.com',
      email: 'staff@gmail.com',
      role: 'admin',
      grantedBy: 'owner@gmail.com',
      grantedAt: '2026-12-18T10:00:00Z',
    },
    {
      id: 'ahmed@users.alfurqaan.local',
      email: 'ahmed@users.alfurqaan.local',
      role: 'finance_officer',
      grantedBy: 'owner@gmail.com',
      grantedAt: '2026-12-18T10:00:00Z',
    },
  ];
  const deduped = deduplicateAdminsByEmail(rows);
  assert.equal(deduped.length, 2);
  const staff = deduped.find((r) => r.email === 'staff@gmail.com');
  assert.equal(staff?.id, 'staff@gmail.com');
});
