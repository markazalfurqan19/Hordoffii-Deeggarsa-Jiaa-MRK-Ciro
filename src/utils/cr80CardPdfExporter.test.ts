import test from 'node:test';
import assert from 'node:assert/strict';
import {
  A4_PORTRAIT_HEIGHT_MM,
  A4_PORTRAIT_WIDTH_MM,
  CR80_GRID_4UP_CAPACITY,
  CR80_GRID_CAPACITY,
  buildCr80PdfFileName,
  computeA4Cr80GridSlots,
  computeA4Grid4UpSlots,
  getCr80LayoutMeta,
} from './cr80CardPdfExporter';
import {
  MEMBER_ID_CARD_PDF_HEIGHT_MM,
  MEMBER_ID_CARD_PDF_WIDTH_MM,
} from './memberIdReportExporter';
import type { MemberSummaryReportRow } from './pdfGenerator';

const mockRow = (memberId: string): MemberSummaryReportRow =>
  ({
    memberId,
    memberName: 'Ahmed Jemal',
    phoneNumber: '+251911000000',
    monthlyPledgeETB: 200,
    annualPledgeETB: 2400,
    totalContributedETB: 1200,
    remainingPledgeETB: 1200,
    monthAmounts: {},
    member: {
      id: memberId,
      memberId,
      fullName: 'Ahmed Jemal',
      phoneNumber: '+251911000000',
      gender: 'male',
      status: 'active',
    },
  }) as unknown as MemberSummaryReportRow;

test('getCr80LayoutMeta returns exact CR80 and A4 physical dimensions', () => {
  const front = getCr80LayoutMeta('cr80_exact_front');
  assert.equal(front.paperWidthMm, MEMBER_ID_CARD_PDF_WIDTH_MM);
  assert.equal(front.paperHeightMm, MEMBER_ID_CARD_PDF_HEIGHT_MM);
  assert.equal(front.alwaysIncludesBack, false);

  const duplex = getCr80LayoutMeta('cr80_exact_duplex');
  assert.equal(duplex.alwaysIncludesBack, true);

  const proof = getCr80LayoutMeta('a4_front_back_proof');
  assert.equal(proof.paperWidthMm, A4_PORTRAIT_WIDTH_MM);
  assert.equal(proof.paperHeightMm, A4_PORTRAIT_HEIGHT_MM);
  assert.equal(proof.supportsCropMarks, true);

  const sheet = getCr80LayoutMeta('a4_batch_grid');
  assert.equal(sheet.cardsPerPage, CR80_GRID_CAPACITY);
  assert.equal(sheet.supportsBackToggle, true);
});

test('computeA4Cr80GridSlots lays out 8 non-overlapping CR80 cards inside A4 bounds and mirrors duplex correctly', () => {
  const frontSlots = computeA4Cr80GridSlots({ includePrintHeader: true, mirrorHorizontal: false });
  const backSlots = computeA4Cr80GridSlots({ includePrintHeader: true, mirrorHorizontal: true });

  assert.equal(frontSlots.length, 8);
  assert.equal(backSlots.length, 8);

  for (const s of frontSlots) {
    assert.ok(s.xMm > 0 && s.xMm + s.widthMm < A4_PORTRAIT_WIDTH_MM);
    assert.ok(s.yMm > 25 && s.yMm + s.heightMm < A4_PORTRAIT_HEIGHT_MM);
    assert.equal(s.widthMm, MEMBER_ID_CARD_PDF_WIDTH_MM);
    assert.equal(s.heightMm, MEMBER_ID_CARD_PDF_HEIGHT_MM);
  }

  // Horizontal mirror swaps col 0 and col 1 coordinates on the same row
  assert.equal(frontSlots[0].xMm, backSlots[1].xMm);
  assert.equal(frontSlots[1].xMm, backSlots[0].xMm);
  assert.equal(frontSlots[0].yMm, backSlots[0].yMm);
});

test('buildCr80PdfFileName formats single and batch names cleanly', () => {
  assert.equal(
    buildCr80PdfFileName({
      rows: [mockRow('ALF/2019/01')],
      ethiopianYear: 2019,
      layout: 'a4_front_back_proof',
    }),
    'Al-Furqaan-CR80-A4-Proof-ALF-2019-01-2019-EC.pdf'
  );
  assert.equal(
    buildCr80PdfFileName({
      rows: [mockRow('ALF-01'), mockRow('ALF-02')],
      ethiopianYear: 2019,
      layout: 'a4_batch_grid',
    }),
    'Al-Furqaan-CR80-A4-Sheet-Batch-2-2019-EC.pdf'
  );
  assert.equal(
    buildCr80PdfFileName({
      rows: [mockRow('ALF-01')],
      ethiopianYear: 2019,
      layout: 'a4_folded_wallet_pass',
    }),
    'Al-Furqaan-CR80-Folded-Badge-ALF-01-2019-EC.pdf'
  );
  assert.equal(
    buildCr80PdfFileName({
      rows: [mockRow('ALF-01')],
      ethiopianYear: 2019,
      layout: 'a4_member_certificate_card',
    }),
    'Al-Furqaan-Member-Summary-Card-ALF-01-2019-EC.pdf'
  );
});

test('new printable templates expose accurate metadata and bounded 4-up large grid slots', () => {
  const folded = getCr80LayoutMeta('a4_folded_wallet_pass');
  assert.equal(folded.alwaysIncludesBack, true);
  assert.equal(folded.cardsPerPage, 2);

  const cert = getCr80LayoutMeta('a4_member_certificate_card');
  assert.equal(cert.alwaysIncludesBack, true);
  assert.equal(cert.supportsCropMarks, true);

  const fourUp = getCr80LayoutMeta('a4_grid_4up_large');
  assert.equal(fourUp.cardsPerPage, CR80_GRID_4UP_CAPACITY);
  assert.equal(fourUp.supportsBackToggle, true);

  const fSlots = computeA4Grid4UpSlots({ includePrintHeader: true, mirrorHorizontal: false });
  const bSlots = computeA4Grid4UpSlots({ includePrintHeader: true, mirrorHorizontal: true });
  assert.equal(fSlots.length, 4);
  for (const s of fSlots) {
    assert.ok(s.xMm > 0 && s.xMm + s.widthMm < A4_PORTRAIT_WIDTH_MM);
    assert.ok(s.yMm > 25 && s.yMm + s.heightMm < A4_PORTRAIT_HEIGHT_MM);
    assert.ok(s.widthMm > MEMBER_ID_CARD_PDF_WIDTH_MM);
  }
  assert.equal(fSlots[0].xMm, bSlots[1].xMm);
  assert.equal(fSlots[0].yMm, bSlots[0].yMm);
});
