import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMemberDirectoryCsvFileName,
  formatMemberDateRangeLabel,
  isMemberInDateRange,
  normalizeRecordDateToIso,
} from './memberDateFilter';

test('normalizeRecordDateToIso supports ISO dates, timestamps, and Ethiopian DD/MM/YY', () => {
  assert.equal(normalizeRecordDateToIso('2026-03-15'), '2026-03-15');
  assert.equal(normalizeRecordDateToIso('2026-03-15T14:30:00.000Z'), '2026-03-15');
  // 01/01/18 E.C. = 2025-09-11
  assert.equal(normalizeRecordDateToIso('01/01/18'), '2025-09-11');
  assert.equal(normalizeRecordDateToIso(''), null);
});

test('isMemberInDateRange filters custom inclusive ranges and handles swapped bounds', () => {
  const memberA = { registrationDate: '2026-01-10', createdAt: '2026-01-10T08:00:00Z' };
  const memberB = { registrationDate: '2026-02-15', createdAt: '2026-02-15T08:00:00Z' };
  const memberC = { registrationDate: '2026-04-01', createdAt: '2026-04-01T08:00:00Z' };

  const customRange = {
    preset: 'custom' as const,
    startDate: '2026-01-01',
    endDate: '2026-02-28',
  };

  assert.equal(isMemberInDateRange(memberA, customRange), true);
  assert.equal(isMemberInDateRange(memberB, customRange), true);
  assert.equal(isMemberInDateRange(memberC, customRange), false);

  // Swapped bounds still evaluate cleanly as [2026-01-01, 2026-02-28]
  assert.equal(
    isMemberInDateRange(memberB, {
      preset: 'custom',
      startDate: '2026-02-28',
      endDate: '2026-01-01',
    }),
    true
  );

  // Open-ended startDate only
  assert.equal(
    isMemberInDateRange(memberC, {
      preset: 'custom',
      startDate: '2026-03-01',
      endDate: '',
    }),
    true
  );
  assert.equal(
    isMemberInDateRange(memberA, {
      preset: 'custom',
      startDate: '2026-03-01',
      endDate: '',
    }),
    false
  );
});

test('isMemberInDateRange filters last_30_days, this_month, and this_year accurately', () => {
  const now = new Date(2026, 2, 20); // 2026-03-20 (Bitootessa 11, 2018 E.C.)
  const recentMember = { registrationDate: '2026-03-05', createdAt: '2026-03-05T09:00:00Z' };
  const olderMember = { registrationDate: '2026-01-10', createdAt: '2026-01-10T09:00:00Z' };

  assert.equal(
    isMemberInDateRange(
      recentMember,
      { preset: 'last_30_days', startDate: '', endDate: '' },
      now
    ),
    true
  );
  assert.equal(
    isMemberInDateRange(
      olderMember,
      { preset: 'last_30_days', startDate: '', endDate: '' },
      now
    ),
    false
  );
  assert.equal(
    isMemberInDateRange(
      recentMember,
      { preset: 'this_month', startDate: '', endDate: '' },
      now
    ),
    false // 2026-03-05 is Yekatit/Guraandhala 26 while 2026-03-20 is Megabit/Bitootessa 11
  );
  assert.equal(
    isMemberInDateRange(
      { registrationDate: '2026-03-18', createdAt: '' },
      { preset: 'this_month', startDate: '', endDate: '' },
      now
    ),
    true
  );
  assert.equal(
    isMemberInDateRange(
      olderMember,
      { preset: 'this_year', startDate: '', endDate: '' },
      now
    ),
    true
  );
});

test('buildMemberDirectoryCsvFileName and formatMemberDateRangeLabel describe the active range', () => {
  const now = new Date(2026, 2, 20);
  assert.equal(
    buildMemberDirectoryCsvFileName(
      { preset: 'custom', startDate: '2026-01-01', endDate: '2026-03-20' },
      5,
      20,
      now
    ),
    'al-furqaan-member-directory-2026-01-01_to_2026-03-20.csv'
  );
  assert.equal(
    buildMemberDirectoryCsvFileName(
      { preset: 'all', startDate: '', endDate: '' },
      20,
      20,
      now
    ),
    'al-furqaan-member-directory-2026-03-20.csv'
  );
  assert.equal(
    formatMemberDateRangeLabel(
      { preset: 'custom', startDate: '2026-01-01', endDate: '2026-03-20' },
      'en',
      now
    ),
    '2026-01-01 → 2026-03-20'
  );
});
