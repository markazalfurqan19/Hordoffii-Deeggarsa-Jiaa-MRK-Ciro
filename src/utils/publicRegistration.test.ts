import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMemberNotesFromPublicReg,
  buildPublicRegistrationPayload,
  isDuplicatePhoneInMembers,
} from './publicRegistration';
import { Member } from '../types';

test('buildPublicRegistrationPayload enforces required schema, pending_review, and strips review fields', () => {
  const { docId, payload } = buildPublicRegistrationPayload(
    {
      fullName: '  Abdurahmaan Ahmad  ',
      phoneNumber: '  +251911223344  ',
      monthlyPledgeETB: 500,
      status: 'monthly',
      category: 'teacher',
      city: 'Chiro',
      email: 'USER@Example.com',
      notes: 'Joining monthly support',
    },
    {
      inviteToken: 'tok_abc123',
      now: new Date('2026-12-19T10:00:00.000Z'),
    }
  );

  assert.match(docId, /^[a-zA-Z0-9_-]+$/);
  assert.match(payload.referenceCode, /^ALF-REG-\d{4}-[A-Z0-9]{6}$/);
  assert.equal(payload.fullName, 'Abdurahmaan Ahmad');
  assert.equal(payload.phoneNumber, '+251911223344');
  assert.equal(payload.email, 'user@example.com');
  assert.equal(payload.monthlyPledgeETB, 500);
  assert.equal(payload.status, 'monthly');
  assert.equal(payload.category, 'teacher');
  assert.equal(payload.source, 'public_link');
  assert.equal(payload.reviewStatus, 'pending_review');
  assert.equal('reviewedBy' in payload, false);
  assert.equal('approvedMemberId' in payload, false);
  assert.equal('submittedByUid' in payload, false);
  assert.equal(payload.inviteToken, 'tok_abc123');
});

test('buildPublicRegistrationPayload normalizes suspended status and rejects too-short inputs', () => {
  const { payload } = buildPublicRegistrationPayload({
    fullName: 'Fatima Ali',
    phoneNumber: '0912345678',
    monthlyPledgeETB: -10,
    status: 'suspended',
  });
  assert.equal(payload.status, 'monthly');
  assert.equal(payload.monthlyPledgeETB, 0);

  assert.throws(() =>
    buildPublicRegistrationPayload({
      fullName: 'A',
      phoneNumber: '0912345678',
      monthlyPledgeETB: 100,
      status: 'monthly',
    })
  );

  assert.throws(() =>
    buildPublicRegistrationPayload({
      fullName: 'Fatima Ali',
      phoneNumber: '123',
      monthlyPledgeETB: 100,
      status: 'monthly',
    })
  );
});

test('buildMemberNotesFromPublicReg and isDuplicatePhoneInMembers work reliably', () => {
  assert.equal(
    buildMemberNotesFromPublicReg('', 'ALF-REG-2019-ABC123'),
    'Public link registration (Ref: ALF-REG-2019-ABC123)'
  );
  assert.equal(
    buildMemberNotesFromPublicReg('Sponsor', 'ALF-REG-2019-ABC123'),
    'Sponsor (Ref: ALF-REG-2019-ABC123)'
  );

  const mockMembers = [
    {
      id: 'm1',
      fullName: 'Ahmad Ali',
      phoneNumber: '+251911223344',
      memberId: 'ALF-M-001',
      monthlyPledgeETB: 500,
      status: 'monthly',
      createdBy: 'u1',
    },
  ] as Member[];

  assert.equal(isDuplicatePhoneInMembers(mockMembers, '0911223344')?.memberId, 'ALF-M-001');
  assert.equal(isDuplicatePhoneInMembers(mockMembers, '0922000000'), null);
});
