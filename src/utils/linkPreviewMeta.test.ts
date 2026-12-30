import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PUBLIC_APP_OG_BASE_URL,
  buildCanonicalShareText,
  buildPlainShareTextWithIsolatedLink,
  buildRichLinkPreviewHtml,
  detectShareLinkKindFromSearch,
  escapeHtmlText,
  formatShortDisplayUrl,
  resolvePublicOriginForPreview,
  resolveShareLinkPreview,
} from './linkPreviewMeta.ts';

test('resolveShareLinkPreview returns branded visual banner images for every link kind', () => {
  const origin = 'https://al-furqaan.org';
  assert.equal(
    resolveShareLinkPreview('default', 'om', origin).absoluteImageUrl,
    'https://al-furqaan.org/og-image.jpg'
  );
  assert.equal(
    resolveShareLinkPreview('id_report', 'om', origin).absoluteImageUrl,
    'https://al-furqaan.org/og-id-report.jpg'
  );
  assert.equal(
    resolveShareLinkPreview('register', 'en', origin).absoluteImageUrl,
    'https://al-furqaan.org/og-register.jpg'
  );
  assert.equal(
    resolveShareLinkPreview('payment', 'om', origin).absoluteImageUrl,
    'https://al-furqaan.org/og-payment.jpg'
  );
  assert.equal(
    resolveShareLinkPreview('receipt', 'en', origin).absoluteImageUrl,
    'https://al-furqaan.org/og-id-report.jpg'
  );
});

test('resolvePublicOriginForPreview falls back to public shared URL for private ais-dev and localhost origins', () => {
  assert.equal(
    resolvePublicOriginForPreview('https://ais-dev-3udpm6akbqg5z4ir5tkvhc-631843664803.europe-west3.run.app'),
    PUBLIC_APP_OG_BASE_URL
  );
  assert.equal(resolvePublicOriginForPreview('http://localhost:3000'), PUBLIC_APP_OG_BASE_URL);
  assert.equal(resolvePublicOriginForPreview('http://127.0.0.1:3000'), PUBLIC_APP_OG_BASE_URL);
  assert.equal(resolvePublicOriginForPreview('https://al-furqaan.org/'), 'https://al-furqaan.org');
});

test('detectShareLinkKindFromSearch maps verify/register/pay/rcpt query parameters accurately', () => {
  assert.equal(detectShareLinkKindFromSearch(''), 'default');
  assert.equal(detectShareLinkKindFromSearch('?verify=pay'), 'payment');
  assert.equal(detectShareLinkKindFromSearch('?pay=cbe&amount=500'), 'payment');
  assert.equal(detectShareLinkKindFromSearch('?verify=portal'), 'portal');
  assert.equal(detectShareLinkKindFromSearch('?verify=portal&rcpt=ALF-REC-1|M1|500|Sadaasa-2019|verified'), 'receipt');
  assert.equal(detectShareLinkKindFromSearch('?verify=v2.abc123'), 'id_report');
  assert.equal(detectShareLinkKindFromSearch('?register=eyJ2IjoxfQ'), 'register');
});

test('formatShortDisplayUrl extracts uppercase hostname cleanly', () => {
  assert.equal(formatShortDisplayUrl('https://al-furqaan.org/?register=abc'), 'AL-FURQAAN.ORG');
  assert.equal(formatShortDisplayUrl('invalid-url'), 'AL-FURQAAN');
});

test('escapeHtmlText escapes HTML special characters safely', () => {
  assert.equal(
    escapeHtmlText('<a href="x">A & \'B\'</a>'),
    '&lt;a href=&quot;x&quot;&gt;A &amp; &#39;B&#39;&lt;/a&gt;'
  );
});

test('buildPlainShareTextWithIsolatedLink puts the URL on its own blank-line-padded line', () => {
  const url = 'https://al-furqaan.org/?register=abc123';
  const result = buildPlainShareTextWithIsolatedLink({
    messageText: `Assalaamu Alaykum! Liinkii:\n${url}\nJazaakumullaahu Khayran.`,
    title: 'Join Al-Furqaan',
    url,
  });
  assert.equal(result, `Assalaamu Alaykum! Liinkii:\n\n${url}\n\nJazaakumullaahu Khayran.`);

  const appended = buildPlainShareTextWithIsolatedLink({
    messageText: 'Galmaa’aa',
    title: 'Join Al-Furqaan',
    url,
  });
  assert.equal(appended, `Galmaa’aa\n\n${url}`);

  const withTitleAndDesc = buildPlainShareTextWithIsolatedLink({
    title: 'Join Al-Furqaan',
    description: 'Register quickly online.',
    url,
  });
  assert.equal(withTitleAndDesc, `Join Al-Furqaan\nRegister quickly online.\n\n${url}`);
});

test('buildCanonicalShareText is idempotent so Liinkii Copy and Liinkii Ergi match character-for-character', () => {
  const url = 'https://al-furqaan.org/?register=xyz789';
  const base = buildCanonicalShareText({
    messageText: `Assalaamu Alaykum!\n${url}\nJazaakumullaahu Khayran.`,
    title: 'Liinkii Galmee',
    description: 'Of-galmeessaa',
    url,
  });
  const copyOutput = buildCanonicalShareText({
    messageText: base,
    title: 'Liinkii Galmee',
    description: 'Of-galmeessaa',
    url,
  });
  const shareOutput = buildCanonicalShareText({
    messageText: base,
    title: 'Liinkii Galmee',
    description: 'Of-galmeessaa',
    url,
  });
  assert.strictEqual(copyOutput, shareOutput);
  assert.equal(copyOutput.split(url).length - 1, 1);
});

test('buildRichLinkPreviewHtml generates side-by-side image card HTML with escaped metadata', () => {
  const html = buildRichLinkPreviewHtml({
    title: 'Al-Furqaan <Official>',
    description: 'Join & support',
    badge: 'Registration Link',
    url: 'https://al-furqaan.org/?register=abc&p=500',
    absoluteImageUrl: 'https://al-furqaan.org/og-register.jpg',
    absoluteFaviconUrl: 'https://al-furqaan.org/pwa-192x192.png',
    hostLabel: 'AL-FURQAAN.ORG',
    altText: 'Al-Furqaan logo card',
    messageText: 'Assalaamu Alaykum!',
  });

  assert.ok(html.includes('<img src="https://al-furqaan.org/og-register.jpg"'));
  assert.ok(html.includes('<img src="https://al-furqaan.org/pwa-192x192.png"'));
  assert.ok(html.includes('href="https://al-furqaan.org/?register=abc&amp;p=500"'));
  assert.ok(html.includes('Al-Furqaan &lt;Official&gt;'));
  assert.ok(html.includes('Join &amp; support'));
  assert.ok(html.includes('Assalaamu Alaykum!'));
  assert.equal(
    resolveShareLinkPreview('register', 'om', 'https://al-furqaan.org').absoluteFaviconUrl,
    'https://al-furqaan.org/pwa-192x192.png'
  );
});
