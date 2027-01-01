import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MEMBER_ID_CARD_HEIGHT,
  MEMBER_ID_CARD_PDF_HEIGHT_MM,
  MEMBER_ID_CARD_PDF_WIDTH_MM,
  MEMBER_ID_CARD_PX_PER_METER,
  MEMBER_ID_CARD_WIDTH,
  buildMemberIdCardShareBundle,
  evaluateMemberYearMonthCards,
  formatMemberPhoneLabel,
  formatMemberSexLabel,
  formatMemberSexOromoLabel,
} from './memberIdReportExporter';
import type { MemberSummaryReportRow } from './pdfGenerator';
import type { CenterSetting, Member } from '../types';

function makeMember(overrides: Partial<Member> = {}): Member {
  return {
    id: 'm1',
    fullName: 'Nasru Ahmed Mohammed',
    phoneNumber: '0911223344',
    gender: 'male',
    memberId: 'ALF-M-113',
    monthlyPledgeETB: 500,
    status: 'monthly',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeRow(monthAmounts: Record<string, number>, monthlyPledgeETB = 500): MemberSummaryReportRow {
  const member = makeMember({ monthlyPledgeETB });
  const totalContributedETB = Object.values(monthAmounts).reduce((s, v) => s + v, 0);
  const annualPledgeETB = monthlyPledgeETB * 12;
  return {
    member,
    memberName: member.fullName,
    memberId: member.memberId,
    phoneNumber: member.phoneNumber,
    monthlyPledgeETB,
    annualPledgeETB,
    monthsParticipated: Object.values(monthAmounts).filter((v) => v > 0).length,
    paidMonths: Object.keys(monthAmounts).filter((k) => monthAmounts[k] > 0),
    monthAmounts,
    totalContributedETB,
    remainingPledgeETB: Math.max(0, annualPledgeETB - totalContributedETB),
    pastElapsedMonthsCount: 2,
    missedPastMonthsCount: 0,
    missedPastPledgeTotalETB: 0,
  };
}

test('ID card PDF and PNG dimensions match standard CR80 ID size (85.67 x 54.00 mm)', () => {
  const widthMm = (MEMBER_ID_CARD_WIDTH / MEMBER_ID_CARD_PX_PER_METER) * 1000;
  const heightMm = (MEMBER_ID_CARD_HEIGHT / MEMBER_ID_CARD_PX_PER_METER) * 1000;

  assert.ok(widthMm <= 86, `Expected width <= 86mm, got ${widthMm.toFixed(2)}mm`);
  assert.ok(heightMm <= 54.5, `Expected height <= 54.5mm, got ${heightMm.toFixed(2)}mm`);
  assert.equal(MEMBER_ID_CARD_HEIGHT, 1296);
  assert.equal(MEMBER_ID_CARD_PDF_WIDTH_MM, 85.67);
  assert.equal(MEMBER_ID_CARD_PDF_HEIGHT_MM, 54.0);
  assert.ok(Math.abs(widthMm - MEMBER_ID_CARD_PDF_WIDTH_MM) < 0.05);
  assert.ok(Math.abs(heightMm - MEMBER_ID_CARD_PDF_HEIGHT_MM) < 0.05);
});

test('evaluateMemberYearMonthCards classifies Paid, Current Month Day 1-20 (YEROON HIN GEENYE) vs Day 21-30 (HIN KAFFALAMNE), Paid in Advance, Partial, Unpaid, and Upcoming', () => {
  const row = makeRow({
    Fulbaana: 500,
    Onkololeessa: 250,
    Muddee: 500,
  });

  // Day 20: current month (Sadaasa) is still within Day 1-20 window -> YEROON HIN GEENYE
  const resultDay20 = evaluateMemberYearMonthCards({
    row,
    ethiopianYear: 2019,
    nowEth: { month: 'Sadaasa', year: 2019, day: 20, monthNumber: 3 },
  });

  assert.equal(resultDay20.sexLabel, 'Male (Dhiira)');
  assert.equal(resultDay20.sexOromoLabel, 'Dhiira');
  assert.equal(resultDay20.phoneLabel, '0911223344');
  assert.equal(resultDay20.paidMonthsCount, 3);
  assert.equal(resultDay20.progressPct, 25);

  const fulbaana = resultDay20.monthCells.find((c) => c.month === 'Fulbaana')!;
  const onko = resultDay20.monthCells.find((c) => c.month === 'Onkololeessa')!;
  const sadaasaDay20 = resultDay20.monthCells.find((c) => c.month === 'Sadaasa')!;
  const muddee = resultDay20.monthCells.find((c) => c.month === 'Muddee')!;
  const amajjii = resultDay20.monthCells.find((c) => c.month === 'Amajjii')!;

  assert.equal(fulbaana.status, 'paid');
  assert.equal(fulbaana.oromoStatusText, 'KAFFALAME');
  assert.equal(onko.status, 'partial');
  assert.equal(onko.oromoStatusText, 'GAR-TOKKOO');
  assert.equal(sadaasaDay20.status, 'upcoming');
  assert.equal(sadaasaDay20.subTag, '(Current Month)');
  assert.equal(sadaasaDay20.oromoStatusText, 'YEROON HIN GEENYE');
  assert.equal(muddee.status, 'paid');
  assert.equal(muddee.subTag, '(Paid in Advance)');
  assert.equal(muddee.oromoStatusText, 'KAFFALAME — Of-Dura');
  assert.equal(amajjii.status, 'upcoming');
  assert.equal(amajjii.oromoStatusText, 'YEROON HIN GEENYE');

  // Day 21+: current month (Sadaasa) has passed Day 20 -> HIN KAFFALE
  const resultDay21 = evaluateMemberYearMonthCards({
    row,
    ethiopianYear: 2019,
    nowEth: { month: 'Sadaasa', year: 2019, day: 21, monthNumber: 3 },
  });
  const sadaasaDay21 = resultDay21.monthCells.find((c) => c.month === 'Sadaasa')!;
  assert.equal(sadaasaDay21.status, 'unpaid_due');
  assert.equal(sadaasaDay21.subTag, '(Current Month)');
  assert.equal(sadaasaDay21.oromoStatusText, 'HIN KAFFALE');

  assert.equal(formatMemberSexLabel('female'), 'Female (Dubartii)');
  assert.equal(formatMemberSexOromoLabel('female'), 'Dubartii');
  assert.equal(formatMemberPhoneLabel(' +251911223344 '), '+251911223344');
  assert.equal(formatMemberPhoneLabel(''), '—');
  assert.equal(formatMemberPhoneLabel(undefined), '—');
});

test('buildMemberIdCardShareBundle generates an unmerged Member ID Report Link (?verify=) and targets distinct WhatsApp and SMS phone numbers', () => {
  const row = makeRow({ Fulbaana: 500, Onkololeessa: 500 });
  row.member.whatsappPhone = '0922334455';
  const center: CenterSetting = {
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    phone: '+251991272425',
  };
  const bundle = buildMemberIdCardShareBundle({
    row,
    center,
    ethiopianYear: 2019,
    nowEth: { month: 'Sadaasa', year: 2019 },
    lang: 'om',
    issuedDateIso: '2026-12-01',
    origin: 'https://alfurqaan.example.com/',
  });

  assert.equal(bundle.memberId, 'ALF-M-113');
  assert.equal(bundle.pngFileName, 'Al-Furqaan-ID-Report-ALF-M-113-2019-EC.png');
  assert.match(bundle.verificationUrl, /^https:\/\/alfurqaan\.example\.com\/\?verify=/);
  assert.ok(bundle.message.includes(bundle.verificationUrl));
  assert.equal(bundle.message.includes(bundle.pngFileName), false);
  assert.match(bundle.whatsappUrl, /^https:\/\/wa\.me\/251922334455\?text=/);
  assert.match(bundle.telegramUrl, /^https:\/\/t\.me\//);
  assert.match(bundle.smsUrl, /^sms:0911223344\?body=/);
});

test('evaluateMemberYearMonthCards leaves months before registrationDate blank and counts unpaid status from registration month onward', () => {
  // 15/03/2019 E.C. (Sadaasa 15, 2019 E.C.) -> Fulbaana & Onkololeessa are before registration
  const row = makeRow({ Muddee: 500 });
  row.member.registrationDate = '15/03/2019';

  const result = evaluateMemberYearMonthCards({
    row,
    ethiopianYear: 2019,
    nowEth: { month: 'Amajjii', year: 2019, day: 10, monthNumber: 5 },
  });

  const fulbaana = result.monthCells.find((c) => c.month === 'Fulbaana')!;
  const onko = result.monthCells.find((c) => c.month === 'Onkololeessa')!;
  const sadaasa = result.monthCells.find((c) => c.month === 'Sadaasa')!;
  const muddee = result.monthCells.find((c) => c.month === 'Muddee')!;
  const amajjii = result.monthCells.find((c) => c.month === 'Amajjii')!;

  assert.equal(fulbaana.isBeforeRegistration, true);
  assert.equal(fulbaana.oromoStatusText, '');
  assert.equal(fulbaana.status, 'upcoming');
  assert.equal(onko.isBeforeRegistration, true);
  assert.equal(onko.oromoStatusText, '');
  assert.equal(sadaasa.isBeforeRegistration, false);
  assert.equal(sadaasa.status, 'unpaid_due');
  assert.equal(sadaasa.oromoStatusText, 'HIN KAFFALE');
  assert.equal(muddee.status, 'paid');
  assert.equal(amajjii.status, 'upcoming');
  assert.equal(amajjii.oromoStatusText, 'YEROON HIN GEENYE');
  // 1 paid out of 10 eligible months (Sadaasa..Hagayya)
  assert.equal(result.progressPct, 10);

  // Retroactive payment recorded before registration month must still be shown as paid
  const retroRow = makeRow({ Fulbaana: 500 });
  retroRow.member.registrationDate = '15/03/2019';
  const retroResult = evaluateMemberYearMonthCards({
    row: retroRow,
    ethiopianYear: 2019,
    nowEth: { month: 'Amajjii', year: 2019, day: 10, monthNumber: 5 },
  });
  const retroFulbaana = retroResult.monthCells.find((c) => c.month === 'Fulbaana')!;
  assert.equal(retroFulbaana.isBeforeRegistration, false);
  assert.equal(retroFulbaana.status, 'paid');
  assert.equal(retroFulbaana.oromoStatusText, 'KAFFALAME');
});
