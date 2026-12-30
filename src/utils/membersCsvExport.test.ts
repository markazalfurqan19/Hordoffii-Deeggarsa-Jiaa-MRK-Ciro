import assert from 'node:assert/strict';
import test from 'node:test';
import { Member, MonthlyPledge } from '../types';
import { buildMembersDirectoryCSV } from './pdfGenerator';

const sampleMembers: Member[] = [
  {
    id: 'm1',
    memberId: 'ALF-M-001',
    fullName: 'Abdurahmaan, Ahmad',
    phoneNumber: '+251 912345678',
    whatsappPhone: '+251912345678',
    telegramUsername: '@abdurahmaan',
    monthlyPledgeETB: 500,
    status: 'monthly',
    category: 'student',
    city: 'Chiro',
    kebele: '01',
    registrationDate: '2025-10-01',
    notes: 'Line1\r\n=SUM(A1:A2)',
    createdBy: 'u1',
    createdAt: '2025-10-01T08:00:00Z',
    updatedAt: '2025-10-01T08:00:00Z',
  },
  {
    id: 'm2',
    memberId: 'ALF-M-002',
    fullName: 'Fatima Ali',
    phoneNumber: '+251 987654321',
    monthlyPledgeETB: 1000,
    status: 'annual',
    category: 'merchant',
    notes: '=1+1',
    createdBy: 'u1',
    createdAt: '2025-10-05T08:00:00Z',
    updatedAt: '2025-10-05T08:00:00Z',
  },
];

const samplePledges: MonthlyPledge[] = [
  {
    id: 'p1',
    pledgeReference: 'ALF-PLG-001',
    memberId: 'ALF-M-001',
    memberName: 'Abdurahmaan, Ahmad',
    monthlyAmountETB: 750,
    startMonth: 'Fulbaana',
    startYear: 2018,
    durationType: 'ongoing',
    paymentFrequency: 'monthly',
    preferredPaymentMethod: 'bank_transfer',
    registrationDate: '2025-10-01',
    status: 'active',
    createdBy: 'u1',
    createdAt: '2025-10-01T08:00:00Z',
    updatedAt: '2025-10-01T08:00:00Z',
  },
];

test('buildMembersDirectoryCSV includes WhatsApp, Telegram, PaidThisMonth, and active pledge amount', () => {
  const paidIds = new Set<string>(['ALF-M-001']);
  const csv = buildMembersDirectoryCSV(sampleMembers, samplePledges, {
    paidThisMonthIds: paidIds,
  });

  const lines = csv.split('\n');
  assert.ok(lines[0].includes('WhatsAppPhone'));
  assert.ok(lines[0].includes('TelegramUsername'));
  assert.ok(lines[0].includes('PaidThisMonth'));

  // Member 1: comma in name quoted, phone untouched, active pledge 750 used, paid Yes
  assert.ok(csv.includes('"Abdurahmaan, Ahmad"'));
  assert.ok(csv.includes('+251 912345678'));
  assert.ok(csv.includes('ALF-PLG-001'));
  assert.ok(csv.includes(',750,Yes,'));

  // Member 2: formula prefix neutralized, paid No
  assert.ok(csv.includes("'=1+1"));
  assert.ok(csv.includes(',1000,No,'));
});

test('buildMembersDirectoryCSV omits PaidThisMonth column when tracker is not passed', () => {
  const csv = buildMembersDirectoryCSV([sampleMembers[1]], []);
  const header = csv.split('\n')[0];
  assert.equal(header.includes('PaidThisMonth'), false);
});
