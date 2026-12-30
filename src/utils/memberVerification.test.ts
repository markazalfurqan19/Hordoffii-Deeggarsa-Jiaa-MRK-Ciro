import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMemberVerificationToken,
  buildMemberVerificationUrl,
  computeVerificationChecksum,
  extractVerificationTokenFromScan,
  parseMemberVerificationToken,
} from './memberVerification';
import { ETHIOPIAN_MONTHS, Member } from '../types';
import { MemberSummaryReportRow } from './pdfGenerator';

function createSampleRow(overrides?: Partial<MemberSummaryReportRow>): MemberSummaryReportRow {
  const member: Member = {
    id: 'doc-1',
    memberId: 'ALF-M-001',
    fullName: 'Firaa Maandii MD',
    phoneNumber: '+251911223344',
    gender: 'male',
    category: 'merchant',
    email: 'firaa@example.com',
    city: 'Ciroo',
    monthlyPledgeETB: 200,
    status: 'monthly',
    registrationDate: '2025-09-12',
    createdBy: 'uid-1',
    createdAt: '2025-09-12T08:00:00Z',
    updatedAt: '2025-09-12T08:00:00Z',
  };

  const monthAmounts: Record<string, number> = {};
  ETHIOPIAN_MONTHS.forEach((m, idx) => {
    monthAmounts[m] = idx < 10 ? 200 : 0;
  });

  return {
    member,
    memberId: member.memberId,
    memberName: member.fullName,
    phoneNumber: member.phoneNumber,
    monthlyPledgeETB: 200,
    annualPledgeETB: 2400,
    monthsParticipated: 10,
    paidMonths: Object.keys(monthAmounts).filter((k) => monthAmounts[k] > 0),
    totalContributedETB: 2000,
    remainingPledgeETB: 400,
    pastElapsedMonthsCount: 10,
    missedPastMonthsCount: 0,
    missedPastPledgeTotalETB: 0,
    monthAmounts,
    ...overrides,
  };
}

test('memberVerification round-trips member summary and authentic checksum cleanly', () => {
  const row = createSampleRow();
  const token = buildMemberVerificationToken({
    row,
    ethiopianYear: 2019,
    nowEth: { month: 'Waxabajjii', year: 2019 },
    issuedDateIso: '2026-12-01',
  });

  const parsed = parseMemberVerificationToken(token);
  assert.equal(parsed.validFormat, true);
  assert.equal(parsed.authentic, true);
  assert.ok(parsed.payload);
  assert.equal(parsed.payload.memberId, 'ALF-M-001');
  assert.equal(parsed.payload.memberName, 'Firaa Maandii MD');
  assert.equal(parsed.payload.ethiopianYear, 2019);
  assert.equal(parsed.payload.paidMonthsCount, 10);
  assert.equal(parsed.payload.totalContributedETB, 2000);
  assert.equal(parsed.payload.monthStatuses.length, 12);
  assert.equal(parsed.payload.monthStatuses[0], 'paid');
  assert.equal(parsed.payload.monthStatuses[10], 'upcoming');
  assert.match(parsed.payload.checksum, /^ALF-CHK-[0-9A-F]{8}$/);
  assert.ok(token.length < 130, `Expected compact QR token < 130 chars, got ${token.length}`);
});

test('memberVerification round-trips custom partial amounts and non-default center phone cleanly', () => {
  const row = createSampleRow({
    monthlyPledgeETB: 300,
    annualPledgeETB: 3600,
    totalContributedETB: 450,
    remainingPledgeETB: 3150,
  });
  row.monthAmounts[ETHIOPIAN_MONTHS[0]] = 300;
  row.monthAmounts[ETHIOPIAN_MONTHS[1]] = 150;
  for (let i = 2; i < ETHIOPIAN_MONTHS.length; i += 1) {
    row.monthAmounts[ETHIOPIAN_MONTHS[i]] = 0;
  }

  const token = buildMemberVerificationToken({
    row,
    ethiopianYear: 2019,
    center: {
      centerName: 'Al-Furqaan',
      phone: '+251900112233',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    nowEth: { month: 'Sadaasa', year: 2019 },
    issuedDateIso: '2026-12-07',
  });
  const parsed = parseMemberVerificationToken(token);
  assert.equal(parsed.validFormat, true);
  assert.equal(parsed.authentic, true);
  assert.equal(parsed.payload?.monthStatuses[0], 'paid');
  assert.equal(parsed.payload?.monthStatuses[1], 'partial');
  assert.equal(parsed.payload?.monthAmounts[0], 300);
  assert.equal(parsed.payload?.monthAmounts[1], 150);
  assert.equal(parsed.payload?.centerPhone, '+251900112233');
  assert.equal(parsed.payload?.issuedDateIso, '2026-12-07');
});

test('memberVerification handles UTF-8 Oromo/Arabic/Ethiopic names and pipe escaping', () => {
  const row = createSampleRow({
    memberName: 'Abdul-Waasi | عبد الواسع | አብዱል',
  });
  const url = buildMemberVerificationUrl({
    row,
    ethiopianYear: 2019,
    origin: 'https://alfurqaan.app/',
    nowEth: { month: 'Waxabajjii', year: 2019 },
  });
  const token = new URL(url).searchParams.get('verify') || '';
  const parsed = parseMemberVerificationToken(token);
  assert.equal(parsed.authentic, true);
  assert.equal(parsed.payload?.memberName, 'Abdul-Waasi | عبد الواسع | አብዱል');
});

test('memberVerification detects tampered v2 and legacy v1 payload checksum mismatches', () => {
  const row = createSampleRow();
  const token = buildMemberVerificationToken({
    row,
    ethiopianYear: 2019,
    nowEth: { month: 'Waxabajjii', year: 2019 },
    issuedDateIso: '2026-12-01',
  });

  const raw = Buffer.from(
    token.replace(/-/g, '+').replace(/_/g, '/'),
    'base64'
  ).toString('utf8');
  const parts = raw.split('|');
  parts[7] = (9999).toString(36);
  const tamperedRaw = parts.join('|');
  const tamperedToken = Buffer.from(tamperedRaw, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  const parsed = parseMemberVerificationToken(tamperedToken);
  assert.equal(parsed.validFormat, true);
  assert.equal(parsed.authentic, false);
  assert.equal(parsed.reason, 'checksum_mismatch');

  // Legacy v1 token format remains supported and tamper-checked
  const legacyV1Body = [
    '1',
    'ALF-M-001',
    'Firaa Maandii MD',
    'm',
    '2019',
    '200',
    '2400',
    '2000',
    '400',
    '10',
    'PPPPPPPPPPUU',
    '5k,5k,5k,5k,5k,5k,5k,5k,5k,5k,0,0',
    '2026-12-01',
    '+251991272425 / +251935097339',
  ].join('|');
  const v1Checksum = computeVerificationChecksum(legacyV1Body);
  const v1Token = Buffer.from(`${legacyV1Body}|${v1Checksum}`, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  const v1Parsed = parseMemberVerificationToken(v1Token);
  assert.equal(v1Parsed.validFormat, true);
  assert.equal(v1Parsed.authentic, true);

  const tamperedV1Token = Buffer.from(`${legacyV1Body.replace('|2000|', '|9999|')}|${v1Checksum}`, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  const tamperedV1Parsed = parseMemberVerificationToken(tamperedV1Token);
  assert.equal(tamperedV1Parsed.validFormat, true);
  assert.equal(tamperedV1Parsed.authentic, false);
  assert.equal(tamperedV1Parsed.reason, 'checksum_mismatch');
});

test('memberVerification rejects empty and malformed tokens', () => {
  assert.equal(parseMemberVerificationToken('').validFormat, false);
  assert.equal(parseMemberVerificationToken('not-a-valid-token').validFormat, false);
  assert.notEqual(
    computeVerificationChecksum('a'),
    computeVerificationChecksum('b')
  );
});

test('buildMemberVerificationPayload classifies current month Day 1-20 as upcoming and Day 21-30 as unpaid_due, and extractVerificationTokenFromScan parses QR scans', () => {
  const row = createSampleRow();
  for (let i = 2; i < ETHIOPIAN_MONTHS.length; i += 1) {
    row.monthAmounts[ETHIOPIAN_MONTHS[i]] = 0;
  }

  // Day 15 of Sadaasa (index 2): unpaid current month should be 'upcoming'
  const day15Token = buildMemberVerificationToken({
    row,
    ethiopianYear: 2019,
    nowEth: { month: 'Sadaasa', year: 2019, day: 15, monthNumber: 3 },
  });
  const day15Parsed = parseMemberVerificationToken(day15Token);
  assert.equal(day15Parsed.authentic, true);
  assert.equal(day15Parsed.payload?.monthStatuses[2], 'upcoming');

  // Day 21 of Sadaasa (index 2): unpaid current month should be 'unpaid_due'
  const day21Token = buildMemberVerificationToken({
    row,
    ethiopianYear: 2019,
    nowEth: { month: 'Sadaasa', year: 2019, day: 21, monthNumber: 3 },
  });
  const day21Parsed = parseMemberVerificationToken(day21Token);
  assert.equal(day21Parsed.authentic, true);
  assert.equal(day21Parsed.payload?.monthStatuses[2], 'unpaid_due');

  const scannedUrl = `https://alfurqaan.app/?verify=${day21Token}`;
  assert.equal(extractVerificationTokenFromScan(scannedUrl), day21Token);
  assert.equal(extractVerificationTokenFromScan(`?verify=${day21Token}`), day21Token);
  assert.equal(extractVerificationTokenFromScan(day21Token), day21Token);
  assert.equal(extractVerificationTokenFromScan('https://example.com/unrelated'), null);
});

