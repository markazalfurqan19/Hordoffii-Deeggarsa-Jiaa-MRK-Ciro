import { Language } from '../i18n';

export type ShareLinkPreviewKind =
  | 'default'
  | 'id_report'
  | 'register'
  | 'payment'
  | 'portal'
  | 'receipt';

export interface ShareLinkPreviewSpec {
  kind: ShareLinkPreviewKind;
  imagePath: string;
  titleOm: string;
  titleEn: string;
  descriptionOm: string;
  descriptionEn: string;
  badgeOm: string;
  badgeEn: string;
  altText: string;
}

export const PUBLIC_APP_OG_BASE_URL =
  'https://ais-pre-3udpm6akbqg5z4ir5tkvhc-631843664803.europe-west3.run.app';

export const FAVICON_VERSION = 'v=3';
export const FAVICON_IMAGE_PATH = '/pwa-192x192.png';
export const FAVICON_ICO_PATH = '/favicon.ico';

export function resolvePublicOriginForPreview(origin?: string): string {
  const candidate = (
    origin ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')
  )
    .trim()
    .replace(/\/+$/, '');
  if (!candidate) return PUBLIC_APP_OG_BASE_URL;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    if (
      host.startsWith('ais-dev-') ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.local')
    ) {
      return PUBLIC_APP_OG_BASE_URL;
    }
    return candidate;
  } catch {
    return PUBLIC_APP_OG_BASE_URL;
  }
}

export const SHARE_LINK_PREVIEW_SPECS: Record<ShareLinkPreviewKind, ShareLinkPreviewSpec> = {
  default: {
    kind: 'default',
    imagePath: '/og-image.jpg',
    titleOm: 'Sirna Buusii Miseensaa Al-Furqaan',
    titleEn: 'Al-Furqaan Member Contribution System',
    descriptionOm:
      "Giddu-gala Hifzii Qur'aanaa Al-Furqaan: Sirna to'annoo miseensotaa, buusii ji'aa, kaffaltii, nagahee PDF fi gabaasa faayinaansii.",
    descriptionEn:
      'Al-Furqaan Quran Memorization Center: Member management, monthly pledges, payments, PDF receipts, and financial reporting.',
    badgeOm: 'Poortaalii Al-Furqaan',
    badgeEn: 'Official Portal',
    altText: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan official logo and digital portal card",
  },
  id_report: {
    kind: 'id_report',
    imagePath: '/og-id-report.jpg',
    titleOm: 'Gabaasa Miseensa Al-Furqaan',
    titleEn: 'Al-Furqaan Member ID Donation Report Link',
    descriptionOm:
      "Liinkii mirkaneessaa fi seenaa buusii ji'oota 12 (Fulbaana–Hagayya) Giddu-gala Hifzii Qur'aanaa Al-Furqaan.",
    descriptionEn:
      'Official signed CR80 verification link showing 12-month Ethiopian Calendar donation history at Al-Furqaan Center.',
    badgeOm: 'Liinkii Gabaasaa',
    badgeEn: 'ID Report Link',
    altText: 'Al-Furqaan Member ID Report Card verification link preview with center logo',
  },
  register: {
    kind: 'register',
    imagePath: '/og-register.jpg',
    titleOm: 'Liinkii Galmee Miseensa Haaraa · Al-Furqaan',
    titleEn: 'Join Al-Furqaan · New Member Registration Link',
    descriptionOm:
      "Deeggarsa Giddu-gala Hifzii Qur'aanaa Al-Furqaan keessatti Telegram, Google ykn Email’n salphaatti of-galmeessaa.",
    descriptionEn:
      'Register directly as a new supporter of Al-Furqaan Quran Memorization Center via Telegram, Google, or Email.',
    badgeOm: 'Galmee Miseensa Haaraa',
    badgeEn: 'Registration Link',
    altText: 'Al-Furqaan New Member Registration invite preview with official center logo',
  },
  payment: {
    kind: 'payment',
    imagePath: '/og-payment.jpg',
    titleOm: 'Kaffaltii Salphaa · CBE (*889#) Fi telebirr (*127#)',
    titleEn: 'Quick Payment · CBE (*889#) & telebirr (*127#)',
    descriptionOm:
      'Gara herreega Markazul Furqaan (CBE 1000642788314) salphaatti kaffalaa koodii FT/Ref mirkaneessaaf ergaa.',
    descriptionEn:
      'Pay quickly to Markazul Furqan (CBE 1000642788314) via *889# or telebirr and submit your FT/Ref confirmation.',
    badgeOm: 'Liinkii Kaffaltii',
    badgeEn: 'Payment Link',
    altText: 'Markazul Furqan CBE and telebirr payment link preview with official logo',
  },
  portal: {
    kind: 'portal',
    imagePath: '/og-id-report.jpg',
    titleOm: 'Poortaalii Deeggaraa Al-Furqaan',
    titleEn: 'Al-Furqaan Public Supporter Portal',
    descriptionOm:
      'Kaardii ID dijitaalaa CR80 mirkaneessaa, kaffaltii CBE/telebirr raawwadhaa, akkasumas SMS baankii qulqulleessaa.',
    descriptionEn:
      'Verify CR80 digital ID badges, make CBE/telebirr payments, and validate bank SMS references.',
    badgeOm: 'Poortaalii Deeggaraa',
    badgeEn: 'Supporter Portal',
    altText: 'Al-Furqaan Public Supporter Portal preview with official logo',
  },
  receipt: {
    kind: 'receipt',
    imagePath: '/og-id-report.jpg',
    titleOm: 'Mirkaneessa Nagahee Buusii PDF · Al-Furqaan',
    titleEn: 'Official Contribution Receipt Verification · Al-Furqaan',
    descriptionOm:
      "Nagahee kaffaltii buusii Giddu-gala Hifzii Qur'aanaa Al-Furqaan QR koodiin mirkaneessaa fi ragaa galmee ilaalaa.",
    descriptionEn:
      'Verify an official Al-Furqaan Quran Memorization Center PDF contribution receipt on the live verification portal.',
    badgeOm: 'Nagahee Mirkaneeffame',
    badgeEn: 'Receipt Verification',
    altText: 'Al-Furqaan official PDF receipt verification card with center logo',
  },
};

export function resolveShareLinkPreview(
  kind: ShareLinkPreviewKind,
  lang: Language = 'om',
  origin?: string
): {
  kind: ShareLinkPreviewKind;
  title: string;
  description: string;
  badge: string;
  imagePath: string;
  absoluteImageUrl: string;
  faviconPath: string;
  absoluteFaviconUrl: string;
  altText: string;
} {
  const spec = SHARE_LINK_PREVIEW_SPECS[kind] || SHARE_LINK_PREVIEW_SPECS.default;
  const resolvedOrigin = origin !== undefined
    ? resolvePublicOriginForPreview(origin)
    : resolvePublicOriginForPreview();
  return {
    kind: spec.kind,
    title: lang === 'om' ? spec.titleOm : spec.titleEn,
    description: lang === 'om' ? spec.descriptionOm : spec.descriptionEn,
    badge: lang === 'om' ? spec.badgeOm : spec.badgeEn,
    imagePath: spec.imagePath,
    absoluteImageUrl: `${resolvedOrigin}${spec.imagePath}`,
    faviconPath: FAVICON_IMAGE_PATH,
    absoluteFaviconUrl: `${resolvedOrigin}${FAVICON_IMAGE_PATH}`,
    altText: spec.altText,
  };
}

export function detectShareLinkKindFromSearch(search: string): ShareLinkPreviewKind {
  const params = new URLSearchParams(search || '');
  if (params.has('rcpt')) return 'receipt';
  const verify = (params.get('verify') || '').trim().toLowerCase();
  if (verify === 'pay' || params.has('pay') || params.has('amount')) return 'payment';
  if (verify === 'portal') return 'portal';
  if (verify) return 'id_report';
  if (params.has('register') || params.has('reg')) return 'register';
  return 'default';
}

function upsertMetaTag(
  attr: 'property' | 'name' | 'itemprop',
  key: string,
  content: string
): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLinkRel(rel: string, href: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function applyDynamicLinkPreviewMeta(
  kind: ShareLinkPreviewKind,
  lang: Language = 'om',
  customTitle?: string,
  customDescription?: string
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const resolved = resolveShareLinkPreview(kind, lang, window.location.origin);
  const title = customTitle?.trim() || resolved.title;
  const description = customDescription?.trim() || resolved.description;
  const currentUrl = window.location.href;

  document.title = title;
  upsertMetaTag('name', 'description', description);
  upsertMetaTag('property', 'og:title', title);
  upsertMetaTag('property', 'og:description', description);
  upsertMetaTag('property', 'og:image', resolved.absoluteImageUrl);
  upsertMetaTag('property', 'og:image:url', resolved.absoluteImageUrl);
  upsertMetaTag('property', 'og:image:secure_url', resolved.absoluteImageUrl);
  upsertMetaTag('property', 'og:image:alt', resolved.altText);
  upsertMetaTag('property', 'og:url', currentUrl);
  upsertMetaTag('itemprop', 'name', title);
  upsertMetaTag('itemprop', 'description', description);
  upsertMetaTag('itemprop', 'image', resolved.absoluteImageUrl);
  upsertMetaTag('name', 'twitter:title', title);
  upsertMetaTag('name', 'twitter:description', description);
  upsertMetaTag('name', 'twitter:image', resolved.absoluteImageUrl);
  upsertMetaTag('name', 'twitter:image:src', resolved.absoluteImageUrl);
  upsertMetaTag('name', 'twitter:image:alt', resolved.altText);
  upsertMetaTag('name', 'twitter:url', currentUrl);
  upsertLinkRel('canonical', `${window.location.origin}${window.location.pathname}`);
  upsertLinkRel('image_src', resolved.absoluteImageUrl);
  upsertLinkRel('shortcut icon', `${FAVICON_ICO_PATH}?${FAVICON_VERSION}`);
  upsertLinkRel('apple-touch-icon', `/apple-touch-icon.png?${FAVICON_VERSION}`);
  const ensureSizedIcon = (sizes: string, href: string, type: string) => {
    let el = document.head.querySelector(`link[rel="icon"][sizes="${sizes}"]`) as HTMLLinkElement | null;
    if (!el) {
      el = document.createElement('link');
      el.setAttribute('rel', 'icon');
      el.setAttribute('sizes', sizes);
      el.setAttribute('type', type);
      document.head.appendChild(el);
    }
    el.setAttribute('href', href);
  };
  ensureSizedIcon('48x48', `/favicon-48x48.png?${FAVICON_VERSION}`, 'image/png');
  ensureSizedIcon('32x32', `/favicon-32x32.png?${FAVICON_VERSION}`, 'image/png');
  ensureSizedIcon('16x16', `/favicon-16x16.png?${FAVICON_VERSION}`, 'image/png');
  ensureSizedIcon('16x16 32x32 48x48', `${FAVICON_ICO_PATH}?${FAVICON_VERSION}`, 'image/x-icon');
  ensureSizedIcon('192x192', `${FAVICON_IMAGE_PATH}?${FAVICON_VERSION}`, 'image/png');
  ensureSizedIcon('512x512', `/pwa-512x512.png?${FAVICON_VERSION}`, 'image/png');
}

export function formatShortDisplayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.host.toUpperCase();
  } catch {
    return 'AL-FURQAAN';
  }
}

export async function downloadPreviewImageAsset(
  imagePath: string,
  fileName: string
): Promise<void> {
  const res = await fetch(imagePath);
  if (!res.ok) throw new Error(`Failed to load preview image (${res.status})`);
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

/**
 * Shares the EXACT same canonical text string as "Liinkii Copy" via Web Share API
 * without duplicating the URL or altering characters across messaging apps.
 */
export async function shareLinkOnly(params: {
  title: string;
  text: string;
  description?: string;
  url: string;
}): Promise<'shared' | 'copied'> {
  const canonicalText = buildCanonicalShareText({
    messageText: params.text,
    title: params.title,
    description: params.description,
    url: params.url,
  });
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({
        text: canonicalText,
      });
      return 'shared';
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return 'shared';
    }
  }
  await navigator.clipboard.writeText(canonicalText);
  return 'copied';
}

export async function shareLinkWithVisualImage(params: {
  imagePath: string;
  fileName: string;
  title: string;
  text: string;
  url: string;
}): Promise<'shared' | 'downloaded'> {
  const outcome = await shareLinkOnly({
    title: params.title,
    text: params.text,
    url: params.url,
  });
  if (outcome === 'shared') return 'shared';
  await downloadPreviewImageAsset(params.imagePath, params.fileName);
  return 'downloaded';
}

export function escapeHtmlText(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPlainShareTextWithIsolatedLink(params: {
  messageText?: string;
  title: string;
  description?: string;
  url: string;
}): string {
  const cleanUrl = params.url.trim();
  const base = (params.messageText || '').trim();
  if (!base) {
    const desc = (params.description || '').trim();
    return desc
      ? `${params.title.trim()}\n${desc}\n\n${cleanUrl}`
      : `${params.title.trim()}\n\n${cleanUrl}`;
  }
  if (base.includes(cleanUrl)) {
    const escapedUrl = cleanUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return base
      .replace(new RegExp(`\\s*${escapedUrl}\\s*`), `\n\n${cleanUrl}\n\n`)
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return `${base}\n\n${cleanUrl}`;
}

export const buildCanonicalShareText = buildPlainShareTextWithIsolatedLink;

export function buildRichLinkPreviewHtml(params: {
  title: string;
  description: string;
  badge: string;
  url: string;
  absoluteImageUrl: string;
  absoluteFaviconUrl?: string;
  hostLabel: string;
  altText: string;
  messageText?: string;
}): string {
  const safeUrl = escapeHtmlText(params.url);
  const safeImg = escapeHtmlText(params.absoluteImageUrl);
  const safeFavicon = params.absoluteFaviconUrl ? escapeHtmlText(params.absoluteFaviconUrl) : '';
  const safeAlt = escapeHtmlText(params.altText);
  const safeTitle = escapeHtmlText(params.title);
  const safeDesc = escapeHtmlText(params.description);
  const safeBadge = escapeHtmlText(params.badge);
  const safeHost = escapeHtmlText(params.hostLabel);
  const faviconHtml = safeFavicon
    ? `<img src="${safeFavicon}" alt="Al-Furqaan" width="14" height="14" style="display:inline-block;width:14px;height:14px;border-radius:9999px;vertical-align:middle;margin-right:5px;border:0;" />`
    : '';
  const messageHtml = params.messageText
    ? `<p style="margin:0 0 10px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;line-height:1.5;color:#111827;white-space:pre-line;">${escapeHtmlText(params.messageText.trim())}</p>`
    : '';

  return `<div style="max-width:560px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">${messageHtml}<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;color:inherit;display:block;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;border-collapse:separate;border-spacing:0;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;background:#f8fafc;"><tr><td style="width:190px;vertical-align:top;background:#07152b;padding:0;"><img src="${safeImg}" alt="${safeAlt}" width="190" style="display:block;width:190px;height:108px;object-fit:cover;border:0;" /></td><td style="vertical-align:middle;padding:10px 14px;"><div style="font-size:10px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;margin-bottom:3px;line-height:14px;">${faviconHtml}<span style="vertical-align:middle;">${safeHost} &middot; ${safeBadge}</span></div><div style="font-size:13px;font-weight:700;color:#0f172a;line-height:1.3;margin-bottom:3px;">${safeTitle}</div><div style="font-size:11px;color:#475569;line-height:1.35;margin-bottom:5px;">${safeDesc}</div><div style="font-size:11px;font-weight:600;color:#1d4ed8;word-break:break-all;">${safeUrl}</div></td></tr></table></a></div>`;
}

export async function copyRichLinkWithVisualImage(params: {
  kind: ShareLinkPreviewKind;
  lang: Language;
  url: string;
  messageText?: string;
  customTitle?: string;
  customDescription?: string;
}): Promise<'rich' | 'text'> {
  const resolved = resolveShareLinkPreview(params.kind, params.lang);
  const title = params.customTitle?.trim() || resolved.title;
  const description = params.customDescription?.trim() || resolved.description;
  const hostLabel = formatShortDisplayUrl(params.url);
  const plainText = buildCanonicalShareText({
    messageText: params.messageText,
    title,
    description,
    url: params.url,
  });
  const html = buildRichLinkPreviewHtml({
    title,
    description,
    badge: resolved.badge,
    url: params.url,
    absoluteImageUrl: resolved.absoluteImageUrl,
    absoluteFaviconUrl: resolved.absoluteFaviconUrl,
    hostLabel,
    altText: resolved.altText,
    messageText: plainText,
  });

  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined'
    ) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([plainText], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]);
      return 'rich';
    }
  } catch {
    // Fall back to plain text copy if rich clipboard is restricted
  }

  await navigator.clipboard.writeText(plainText);
  return 'text';
}

async function convertImageToPngBlob(imagePath: string): Promise<Blob | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const res = await fetch(imagePath);
  if (!res.ok) return null;
  const sourceBlob = await res.blob();
  const objectUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = objectUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 1200;
    canvas.height = img.naturalHeight || 630;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function copyPreviewImageToClipboard(
  imagePath: string,
  fallbackFileName: string
): Promise<'copied' | 'downloaded'> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined'
    ) {
      const pngBlob = await convertImageToPngBlob(imagePath);
      if (pngBlob) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        return 'copied';
      }
    }
  } catch {
    // Fall back to saving the banner image locally
  }
  await downloadPreviewImageAsset(imagePath, fallbackFileName);
  return 'downloaded';
}

