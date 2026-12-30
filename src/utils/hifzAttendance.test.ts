import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHifzAttendanceCSV,
  buildHifzAttendanceDocId,
  buildHifzAttendancePayload,
  computeHifzAttendanceStats,
  formatHifzSessionLabel,
} from './hifzAttendance';
import type { HifzAttendanceRecord } from '../types';

test('buildHifzAttendanceDocId produces deterministic Firestore-safe IDs per date, session, and member', () => {
  const id1 = buildHifzAttendanceDocId('2026-12-23', 'fajr', 'ALF-M-001');
  const id2 = buildHifzAttendanceDocId('2026-12-23', 'afternoon', 'ALF-M-001');
  assert.equal(id1, '2026-12-23_fajr_ALF-M-001');
  assert.equal(id2, '2026-12-23_afternoon_ALF-M-001');
  assert.notEqual(id1, id2);
  assert.match(buildHifzAttendanceDocId('2026-12-23', 'maghrib', 'ALF / #7'), /^[a-zA-Z0-9_-]+$/);
});

test('buildHifzAttendancePayload enforces Firestore blueprint constraints with zero undefined fields', () => {
  const payload = buildHifzAttendancePayload({
    memberId: 'ALF-M-012',
    memberName: '   ',
    sessionType: 'morning',
    scanSource: 'qr_camera',
    verified: true,
    recordedBy: 'uid-staff-1',
    halqa: 'Halqaa 1',
    dateKey: '2026-12-23',
    ethiopianYear: 2019,
    now: new Date('2026-12-23T05:30:00Z'),
  });

  assert.equal(payload.recordId, '2026-12-23_morning_ALF-M-012');
  assert.equal(payload.memberName, 'ALF-M-012');
  assert.equal(payload.dateKey, '2026-12-23');
  assert.equal(payload.sessionType, 'morning');
  assert.equal(payload.halqa, 'Halqaa 1');
  assert.equal('notes' in payload, false);
  assert.ok(Object.values(payload).every((v) => v !== undefined));
});

test('computeHifzAttendanceStats counts unique members, per-session totals, and attendance rate', () => {
  const sample: HifzAttendanceRecord[] = [
    {
      id: '1',
      recordId: '2026-12-23_fajr_M1',
      memberId: 'M1',
      memberName: 'Ahmad',
      dateKey: '2026-12-23',
      ethiopianDateLabel: 'Mudde 14, 2019',
      ethiopianYear: 2019,
      sessionType: 'fajr',
      timeLabel: '05:45',
      checkedInAtIso: '2026-12-23T05:45:00Z',
      scanSource: 'qr_camera',
      verified: true,
      recordedBy: 'u1',
    },
    {
      id: '2',
      recordId: '2026-12-23_morning_M1',
      memberId: 'M1',
      memberName: 'Ahmad',
      dateKey: '2026-12-23',
      ethiopianDateLabel: 'Mudde 14, 2019',
      ethiopianYear: 2019,
      sessionType: 'morning',
      timeLabel: '08:00',
      checkedInAtIso: '2026-12-23T08:00:00Z',
      scanSource: 'manual_select',
      verified: true,
      recordedBy: 'u1',
    },
    {
      id: '3',
      recordId: '2026-12-23_fajr_M2',
      memberId: 'M2',
      memberName: 'Bilal',
      dateKey: '2026-12-23',
      ethiopianDateLabel: 'Mudde 14, 2019',
      ethiopianYear: 2019,
      sessionType: 'fajr',
      timeLabel: '05:50',
      checkedInAtIso: '2026-12-23T05:50:00Z',
      scanSource: 'qr_camera',
      verified: true,
      recordedBy: 'u1',
    },
  ];

  const stats = computeHifzAttendanceStats({
    records: sample,
    activeMembersCount: 4,
    selectedSession: 'fajr',
  });
  assert.equal(stats.totalCheckIns, 3);
  assert.equal(stats.uniqueMembersCount, 2);
  assert.equal(stats.sessionCheckIns, 2);
  assert.equal(stats.attendanceRatePct, 50);
  assert.equal(stats.bySession.fajr, 2);
  assert.equal(stats.bySession.morning, 1);

  const csv = buildHifzAttendanceCSV(sample, 'en');
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('Fajr Session'));
  assert.ok(csv.includes('Ahmad'));
  assert.equal(formatHifzSessionLabel('maghrib', 'om'), 'Maghriba');
});
