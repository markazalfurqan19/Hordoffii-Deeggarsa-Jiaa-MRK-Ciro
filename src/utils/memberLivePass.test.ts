import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLivePassToVerificationPayload,
  buildLivePassKey,
  buildMemberLivePassDoc,
  computeLivePassFingerprint,
  getMonthPaymentStateFromLivePass,
  resolveLivePassRefFromVerifyParam,
} from './memberLivePass';
import { buildMemberVerificationToken } from './memberVerification';
import type { MemberSummaryReportRow } from './pdfGenerator';
import type { Contribution } from '../types';

const makeRow = (overrides?: Partial<MemberSummaryReportRow>): MemberSummaryReportRow =>
  ({
    member: {
      id: 'doc-1',
      memberId: 'ALF-M-001',
      fullName: 'Abdurrahman Ahmad',
      gender: 'male',
      phoneNumber: '+251911223344',
      email: 'private@example.com',
      city: 'Chiro',
      monthlyPledgeETB: 1000,
      status: 'monthly',
      registrationDate: '2026-01-01',
      createdBy: 'uid-1',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    memberName: 'Abdurrahman Ahmad',
    memberId: 'ALF-M-001',
    phoneNumber: '+251911223344',
    monthlyPledgeETB: 1000,
    annualPledgeETB: 12000,
    monthsParticipated: 2,
    paidMonths: ['Fulbaana', 'Onkololeessa'],
    monthAmounts: { Fulbaana: 1000, Onkololeessa: 500 },
    totalContributedETB: 1500,
    remainingPledgeETB: 10500,
    pastElapsedMonthsCount: 3,
    missedPastMonthsCount: 1,
    missedPastPledgeTotalETB: 1000,
    ...overrides,
  }) as MemberSummaryReportRow;

test('buildLivePassKey creates deterministic Firestore-safe keys', () => {
  assert.equal(buildLivePassKey('ALF-M-001', 2019), 'ALF-M-001_2019');
  assert.equal(buildLivePassKey('ALF / 2019 #07', 2019), 'ALF-2019-07_2019');
  assert.match(buildLivePassKey('member:test@x', 2020), /^[a-zA-Z0-9_-]+$/);
});

test('resolveLivePassRefFromVerifyParam parses both short keys and existing base64url tokens', () => {
  const shortRef = resolveLivePassRefFromVerifyParam('ALF-M-001_2019');
  assert.deepEqual(shortRef, {
    memberId: 'ALF-M-001',
    ethiopianYear: 2019,
    passKey: 'ALF-M-001_2019',
    isShortKey: true,
  });

  const token = buildMemberVerificationToken({
    row: makeRow(),
    ethiopianYear: 2019,
    nowEth: { month: 'Mudde', year: 2019, day: 10 },
  });
  const tokenRef = resolveLivePassRefFromVerifyParam(token);
  assert.deepEqual(tokenRef, {
    memberId: 'ALF-M-001',
    ethiopianYear: 2019,
    passKey: 'ALF-M-001_2019',
    isShortKey: false,
  });

  assert.equal(resolveLivePassRefFromVerifyParam(''), null);
  assert.equal(resolveLivePassRefFromVerifyParam('not-a-valid-token!!!'), null);
});

test('buildMemberLivePassDoc excludes PII and reflects latest payment fingerprint changes', () => {
  const nowEth = { month: 'Mudde', year: 2019, day: 10 };
  const contribs: Contribution[] = [
    {
      id: 'c1',
      memberId: 'ALF-M-001',
      memberName: 'Abdurrahman Ahmad',
      receiptNumber: 'ALF-REC-2019-0010',
      amountETB: 1000,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'cbe',
      paymentDate: '2026-09-20',
      status: 'verified',
      recordedBy: 'staff-1',
      createdAt: '2026-09-20T08:00:00Z',
    },
  ];

  const doc1 = buildMemberLivePassDoc({
    row: makeRow(),
    contributions: contribs,
    ethiopianYear: 2019,
    updatedBy: 'staff-1',
    nowEth,
  });

  // Zero-PII guarantee
  assert.equal('phoneNumber' in doc1, false);
  assert.equal('email' in doc1, false);
  assert.equal('city' in doc1, false);
  assert.equal(doc1.monthStatuses.length, 12);
  assert.equal(doc1.monthAmounts.length, 12);
  assert.equal(doc1.latestReceiptNumber, 'ALF-REC-2019-0010');

  // Fingerprint ignores volatile timestamps
  const doc1Copy = { ...doc1, updatedAt: '2099-01-01T00:00:00Z' };
  assert.equal(computeLivePassFingerprint(doc1), computeLivePassFingerprint(doc1Copy));

  // New payment updates fingerprint and live pass lookup immediately
  const doc2 = buildMemberLivePassDoc({
    row: makeRow({
      totalContributedETB: 2500,
      remainingPledgeETB: 9500,
      monthAmounts: { Fulbaana: 1000, Onkololeessa: 1000, Sadaasa: 500 },
    }),
    contributions: [
      ...contribs,
      {
        ...contribs[0],
        id: 'c2',
        receiptNumber: 'ALF-REC-2019-0021',
        ethiopianMonth: 'Onkololeessa',
        paymentDate: '2026-10-20',
      },
    ],
    ethiopianYear: 2019,
    updatedBy: 'staff-1',
    nowEth,
  });

  assert.notEqual(computeLivePassFingerprint(doc1), computeLivePassFingerprint(doc2));

  const merged = applyLivePassToVerificationPayload(undefined, doc2);
  assert.equal(merged.totalContributedETB, 2500);
  assert.equal(merged.monthStatuses[0], 'paid');
  assert.equal(merged.monthStatuses[1], 'paid');
  assert.equal(merged.monthStatuses[2], 'partial');

  // Payment link status check automatically detects paid/partial months
  assert.equal(getMonthPaymentStateFromLivePass(doc2, 'Onkololeessa').isPaid, true);
  assert.equal(getMonthPaymentStateFromLivePass(doc2, 'Sadaasa').isPartial, true);
  assert.equal(getMonthPaymentStateFromLivePass(doc2, 'Mudde').isPaid, false);
});

test('buildMemberLivePassDoc normalizes missing gender and edge-case fields for strict Firestore rules', () => {
  const legacyRow = makeRow({
    member: {
      ...makeRow().member,
      gender: undefined,
      fullName: '   ',
    },
    memberName: '   ',
    memberId: 'ALF-M-099',
    monthlyPledgeETB: Number.NaN,
    annualPledgeETB: Number.NaN,
    totalContributedETB: 5000,
    remainingPledgeETB: -250,
    monthAmounts: { Fulbaana: -100, Onkololeessa: Number.NaN, Sadaasa: 500 },
  });

  const liveDoc = buildMemberLivePassDoc({
    row: legacyRow,
    ethiopianYear: 2019,
    updatedBy: 'owner-uid',
    nowEth: { month: 'Mudde', year: 2019, day: 10 },
  });

  assert.equal(liveDoc.gender, 'unspecified');
  assert.equal(liveDoc.memberName, 'ALF-M-099');
  assert.equal(liveDoc.monthlyPledgeETB, 0);
  assert.equal(liveDoc.annualPledgeETB, 0);
  assert.equal(liveDoc.remainingPledgeETB, 0);
  assert.equal(liveDoc.monthStatuses.length, 12);
  assert.equal(liveDoc.monthAmounts.length, 12);
  assert.ok(liveDoc.monthAmounts.every((n) => Number.isFinite(n) && n >= 0));
  assert.ok(
    liveDoc.monthStatuses.every((s) =>
      ['paid', 'partial', 'unpaid_due', 'upcoming'].includes(s)
    )
  );
  assert.ok(
    Object.values(liveDoc).every((val) => val !== undefined),
    'no field should be undefined (ignoreUndefinedProperties would strip required keys)'
  );
});

