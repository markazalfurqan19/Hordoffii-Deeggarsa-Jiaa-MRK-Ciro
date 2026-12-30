import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeTelegramBotUsername,
  normalizeTelegramRawUser,
  parseTelegramHashAuth,
  parseTelegramQueryAuth,
  generateAutoTelegramAccountSecret,
  formatTelegramAccountValue,
  buildTelegramAccountLink,
  formatWhatsAppAccountValue,
  buildWhatsAppAccountLink,
  parseWhatsAppQueryIdentity,
  detectSocialRegistrationChannel,
} from './telegramAuth';
import {
  buildMemberRegistrationToken,
  parseMemberRegistrationToken,
} from './registrationLink';

test('normalizeTelegramBotUsername strips @ and t.me prefixes safely', () => {
  assert.equal(normalizeTelegramBotUsername('@AlFurqanBot'), 'AlFurqanBot');
  assert.equal(normalizeTelegramBotUsername('https://t.me/alfurqan_reg_bot'), 'alfurqan_reg_bot');
  assert.equal(normalizeTelegramBotUsername('t.me/mybot123?start=abc'), 'mybot123');
  assert.equal(normalizeTelegramBotUsername('bad handle!'), '');
  assert.equal(normalizeTelegramBotUsername('ab'), '');
});

test('normalizeTelegramRawUser requires a valid username and computes displayHandle & fullName', () => {
  const valid = normalizeTelegramRawUser(
    {
      id: 123456789,
      username: 'ahmad_ali',
      first_name: 'Ahmad',
      last_name: 'Ali',
    },
    'webapp'
  );
  assert.ok(valid);
  assert.equal(valid.username, 'ahmad_ali');
  assert.equal(valid.displayHandle, '@ahmad_ali');
  assert.equal(valid.fullName, 'Ahmad Ali');
  assert.equal(valid.id, '123456789');

  const noUsername = normalizeTelegramRawUser({ id: 99, first_name: 'NoHandle' }, 'webapp');
  assert.equal(noUsername, null);
});

test('parseTelegramHashAuth parses #tgAuthResult and #tgWebAppData', () => {
  const payload = Buffer.from(
    JSON.stringify({
      id: 778899,
      username: 'fatima_nur',
      first_name: 'Fatima',
      last_name: 'Nur',
    }),
    'utf8'
  ).toString('base64');

  const fromWidgetHash = parseTelegramHashAuth(`#tgAuthResult=${payload}`);
  assert.ok(fromWidgetHash);
  assert.equal(fromWidgetHash.displayHandle, '@fatima_nur');
  assert.equal(fromWidgetHash.fullName, 'Fatima Nur');
  assert.equal(fromWidgetHash.source, 'hash_callback');

  const tgWebAppUser = encodeURIComponent(
    JSON.stringify({ id: 554433, username: 'bilal_chiro', first_name: 'Bilal' })
  );
  const fromWebAppHash = parseTelegramHashAuth(`#tgWebAppData=user%3D${encodeURIComponent(tgWebAppUser)}`);
  assert.ok(fromWebAppHash);
  assert.equal(fromWebAppHash.displayHandle, '@bilal_chiro');

  const directWebApp = parseTelegramHashAuth(
    `#tgWebAppData=${encodeURIComponent(`user=${JSON.stringify({ id: 554433, username: 'bilal_chiro', first_name: 'Bilal' })}`)}`
  );
  assert.ok(directWebApp);
  assert.equal(directWebApp.displayHandle, '@bilal_chiro');
  assert.equal(directWebApp.source, 'webapp');
  assert.equal(parseTelegramHashAuth('#tgAuthResult=invalid_base64!'), null);
});

test('parseTelegramQueryAuth parses ?tg_username launch params cleanly', () => {
  const parsed = parseTelegramQueryAuth('?tg_username=omar_haji&tg_first_name=Omar&tg_last_name=Haji&tg_id=42');
  assert.ok(parsed);
  assert.equal(parsed.displayHandle, '@omar_haji');
  assert.equal(parsed.fullName, 'Omar Haji');
  assert.equal(parsed.id, '42');
  assert.equal(parsed.source, 'query_param');
});

test('generateAutoTelegramAccountSecret yields unique strong secrets >= 20 chars', () => {
  const a = generateAutoTelegramAccountSecret();
  const b = generateAutoTelegramAccountSecret();
  assert.ok(a.length >= 20);
  assert.notEqual(a, b);
});

test('registrationLink token round-trips telegramBotUsername alongside defaults', () => {
  const token = buildMemberRegistrationToken({
    centerName: 'Markaz Al-Furqaan',
    defaultPledgeETB: 1000,
    defaultCategory: 'supporter',
    telegramBotUsername: '@AlFurqanRegBot',
    inviteId: 'REG-TEST01',
    createdAtIso: '2026-12-14',
  });
  const parsed = parseMemberRegistrationToken(token);
  assert.ok(parsed);
  assert.equal(parsed.inviteId, 'REG-TEST01');
  assert.equal(parsed.centerName, 'Markaz Al-Furqaan');
  assert.equal(parsed.defaultPledgeETB, 1000);
  assert.equal(parsed.defaultCategory, 'supporter');
  assert.equal(parsed.telegramBotUsername, 'AlFurqanRegBot');
});

test('formatTelegramAccountValue and buildTelegramAccountLink normalize handles and t.me links', () => {
  assert.equal(formatTelegramAccountValue('ahmad_ali'), '@ahmad_ali');
  assert.equal(formatTelegramAccountValue('@ahmad_ali'), '@ahmad_ali');
  assert.equal(formatTelegramAccountValue('https://t.me/ahmad_ali?start=1'), 'https://t.me/ahmad_ali');
  assert.equal(buildTelegramAccountLink('@ahmad_ali'), 'https://t.me/ahmad_ali');
  assert.equal(buildTelegramAccountLink('https://t.me/ahmad_ali'), 'https://t.me/ahmad_ali');
});

test('formatWhatsAppAccountValue and parseWhatsAppQueryIdentity normalize Ethiopian numbers and wa.me links within 30 chars', () => {
  assert.equal(formatWhatsAppAccountValue('0912345678'), 'https://wa.me/251912345678');
  assert.equal(formatWhatsAppAccountValue('+251 912 345 678'), 'https://wa.me/251912345678');
  assert.equal(formatWhatsAppAccountValue('https://wa.me/251912345678'), 'https://wa.me/251912345678');
  assert.ok(formatWhatsAppAccountValue('+251912345678').length <= 30);
  assert.equal(buildWhatsAppAccountLink('0912345678'), 'https://wa.me/251912345678');

  const parsed = parseWhatsAppQueryIdentity('?whatsapp=0911223344');
  assert.ok(parsed);
  assert.equal(parsed.digits, '251911223344');
  assert.equal(parsed.accountLink, 'https://wa.me/251911223344');
  assert.equal(parseWhatsAppQueryIdentity('?whatsapp=12'), null);
});

test('detectSocialRegistrationChannel identifies Telegram and WhatsApp sources accurately', () => {
  assert.equal(detectSocialRegistrationChannel({ hasTelegramWebApp: true }), 'telegram');
  assert.equal(detectSocialRegistrationChannel({ search: '?tg_username=omar_haji' }), 'telegram');
  assert.equal(detectSocialRegistrationChannel({ search: '?utm_source=whatsapp' }), 'whatsapp');
  assert.equal(detectSocialRegistrationChannel({ referrer: 'https://l.whatsapp.com/' }), 'whatsapp');
  assert.equal(detectSocialRegistrationChannel({ referrer: 'https://t.me/alfurqan' }), 'telegram');
  assert.equal(detectSocialRegistrationChannel({ search: '?whatsapp=0911223344' }), 'whatsapp');
  assert.equal(detectSocialRegistrationChannel({ userAgent: 'Mozilla/5.0 TelegramBot' }), 'telegram');
  assert.equal(detectSocialRegistrationChannel({ search: '?reg=abc', referrer: '' }), null);
});
