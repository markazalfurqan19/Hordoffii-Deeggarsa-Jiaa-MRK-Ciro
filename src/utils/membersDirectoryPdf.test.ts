import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMembersDirectoryPdfFileName,
  computeMembersDirectoryPdfSummary,
} from './pdfGenerator';
import { Member, MonthlyPledge } from '../types';

function makeMember(overrides: Partial<Member>): Member {
  return {
    id: overrides.memberId || 'm1',
    memberId: overrides.memberId || 'ALF-0001',
    fullName: overrides.fullName || 'Test Member',
    gender: overrides.gender || 'male',
    phoneNumber: overrides.phoneNumber || '0911000000',
    monthlyPledgeETB: overrides.monthlyPledgeETB ?? 200,
    status: overrides.status || 'active',
    createdBy: 'admin-uid',
    createdAt: '2026-09-12T00:00:00.000Z',
    updatedAt: '2026-09-12T00:00:00.000Z',
    ...overrides,
  };
}

test('buildMembersDirectoryPdfFileName distinguishes complete vs filtered exports', () => {
  assert.equal(
    buildMembersDirectoryPdfFileName('complete', '2026-12-22'),
    'Al-Furqaan-Complete-Members-Directory-2026-12-22.pdf'
  );
  assert.equal(
    buildMembersDirectoryPdfFileName('filtered', '2026-12-22'),
    'Al-Furqaan-Filtered-Members-Directory-2026-12-22.pdf'
  );
});

test('computeMembersDirectoryPdfSummary counts active/inactive members and prefers active pledges', () => {
  const members: Member[] = [
    makeMember({ memberId: 'ALF-0001', monthlyPledgeETB: 200, status: 'active' }),
    makeMember({ memberId: 'ALF-0002', monthlyPledgeETB: 300, status: 'active' }),
    makeMember({ memberId: 'ALF-0003', monthlyPledgeETB: 150, status: 'suspended' }),
  ];
  const pledges: MonthlyPledge[] = [
    {
      id: 'p1',
      pledgeReference: 'PLG-1',
      memberId: 'ALF-0001',
      memberName: 'M1',
      startMonth: 'Fulbaana',
      startYear: 2019,
      monthlyAmountETB: 500,
      durationType: 'ongoing',
      paymentFrequency: 'monthly',
      preferredPaymentMethod: 'cbe',
      registrationDate: '2026-09-12',
      status: 'active',
      createdBy: 'admin-uid',
      createdAt: '2026-09-12T00:00:00.000Z',
      updatedAt: '2026-09-12T00:00:00.000Z',
    },
    {
      id: 'p2',
      pledgeReference: 'PLG-2',
      memberId: 'ALF-0002',
      memberName: 'M2',
      startMonth: 'Fulbaana',
      startYear: 2019,
      monthlyAmountETB: 999,
      durationType: 'ongoing',
      paymentFrequency: 'monthly',
      preferredPaymentMethod: 'cbe',
      registrationDate: '2026-09-12',
      status: 'suspended',
      createdBy: 'admin-uid',
      createdAt: '2026-09-12T00:00:00.000Z',
      updatedAt: '2026-09-12T00:00:00.000Z',
    },
  ];

  const summary = computeMembersDirectoryPdfSummary(members, pledges);
  assert.equal(summary.totalMembers, 3);
  assert.equal(summary.activeCount, 2);
  assert.equal(summary.inactiveCount, 1);
  // Active pledge 500 overrides 200; suspended pledge 999 ignored (uses 300); suspended member pledge 150 included
  assert.equal(summary.totalMonthlyPledgeETB, 950);
});
