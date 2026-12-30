import {
  CenterSetting,
  Contribution,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  PledgeHistoryEntry,
  formatEthiopianDate,
} from '../types';
import { setWorkspaceAccessToken } from '../firebase';
import { SyncedTableModel, buildSyncedPeriodRangeReportModel } from './excelExport';

export class WorkspaceAuthExpiredError extends Error {
  constructor(message = 'Google Workspace session expired. Please reconnect.') {
    super(message);
    this.name = 'WorkspaceAuthExpiredError';
  }
}

async function workspaceFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    setWorkspaceAccessToken(null);
    throw new WorkspaceAuthExpiredError();
  }

  if (!res.ok) {
    let message = `Google API error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        message = errJson.error.message;
      }
    } catch {
      // keep default status message
    }
    throw new Error(message);
  }

  return res;
}

/* ========================================================================== */
/* Google Drive API                                                           */
/* ========================================================================== */

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

export async function listDriveFiles(
  accessToken: string,
  options?: { mimeType?: string; nameContains?: string; pageSize?: number }
): Promise<DriveFileItem[]> {
  const clauses = ['trashed = false'];
  if (options?.mimeType) {
    clauses.push(`mimeType = '${options.mimeType.replace(/'/g, "\\'")}'`);
  }
  if (options?.nameContains) {
    clauses.push(`name contains '${options.nameContains.replace(/'/g, "\\'")}'`);
  }

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: String(options?.pageSize ?? 25),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink)',
  });

  const res = await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files || [];
}

async function ensureAlFurqaanDriveFolder(accessToken: string): Promise<string> {
  const params = new URLSearchParams({
    q: "name = 'Al-Furqaan Backups' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
    pageSize: '1',
    fields: 'files(id,name)',
  });
  const searchRes = await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  const existing = (await searchRes.json()) as { files?: { id: string }[] };
  if (existing.files && existing.files.length > 0) {
    return existing.files[0].id;
  }

  const createRes = await workspaceFetch('https://www.googleapis.com/drive/v3/files?fields=id', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Al-Furqaan Backups',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

function buildJsonMultipartBody(
  metadata: Record<string, unknown>,
  contentObj: unknown
): { boundary: string; body: string } {
  const content = JSON.stringify(contentObj, null, 2);
  const boundary = `alfurqaan_${Date.now().toString(36)}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;
  return { boundary, body };
}

function buildBackupContent(payload: {
  members: Member[];
  contributions: Contribution[];
  centerSettings: CenterSetting;
}) {
  return {
    exportedAt: new Date().toISOString(),
    ethiopianDate: formatEthiopianDate(new Date(), { includeTime: true, withMonthName: true }),
    centerName: payload.centerSettings.centerName,
    totalMembers: payload.members.length,
    totalContributions: payload.contributions.length,
    members: payload.members,
    contributions: payload.contributions,
  };
}

export async function uploadBackupToDrive(
  accessToken: string,
  payload: {
    members: Member[];
    contributions: Contribution[];
    centerSettings: CenterSetting;
  }
): Promise<DriveFileItem> {
  const folderId = await ensureAlFurqaanDriveFolder(accessToken);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `Al-Furqaan-Backup-${dateStamp}.json`;

  const metadata = {
    name: fileName,
    mimeType: 'application/json',
    parents: [folderId],
    description: 'Al-Furqaan Member & Contribution Backup',
  };

  const { boundary, body } = buildJsonMultipartBody(metadata, buildBackupContent(payload));

  const res = await workspaceFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  return (await res.json()) as DriveFileItem;
}

export async function upsertAutoBackupToDrive(
  accessToken: string,
  payload: {
    members: Member[];
    contributions: Contribution[];
    centerSettings: CenterSetting;
  }
): Promise<DriveFileItem> {
  const folderId = await ensureAlFurqaanDriveFolder(accessToken);
  const autoFileName = 'Al-Furqaan-AutoBackup.json';

  const searchParams = new URLSearchParams({
    q: `name = '${autoFileName}' and '${folderId}' in parents and trashed = false`,
    pageSize: '1',
    fields: 'files(id,name)',
  });
  const searchRes = await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files?${searchParams.toString()}`,
    accessToken
  );
  const existing = (await searchRes.json()) as { files?: { id: string }[] };
  const existingId = existing.files?.[0]?.id;

  const content = buildBackupContent(payload);

  if (existingId) {
    const { boundary, body } = buildJsonMultipartBody(
      {
        name: autoFileName,
        mimeType: 'application/json',
        description: 'Al-Furqaan Live Auto-Synced Backup',
      },
      content
    );
    const res = await workspaceFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existingId
      )}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`,
      accessToken,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
    return (await res.json()) as DriveFileItem;
  }

  const { boundary, body } = buildJsonMultipartBody(
    {
      name: autoFileName,
      mimeType: 'application/json',
      parents: [folderId],
      description: 'Al-Furqaan Live Auto-Synced Backup',
    },
    content
  );
  const res = await workspaceFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  return (await res.json()) as DriveFileItem;
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  await workspaceFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'DELETE',
  });
}

/* ========================================================================== */
/* Google Sheets API                                                          */
/* ========================================================================== */

export interface SheetSyncResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  syncedMembers: number;
  syncedContributions: number;
  syncedAt: string;
}

interface SpreadsheetMetadata {
  spreadsheetId: string;
  spreadsheetUrl: string;
  properties?: { title?: string };
  sheets?: { properties?: { sheetId?: number; title?: string } }[];
}

export async function createAlFurqaanSpreadsheet(
  accessToken: string,
  title: string
): Promise<SpreadsheetMetadata> {
  const res = await workspaceFetch('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title },
      sheets: [
        { properties: { title: 'Contributions' } },
        { properties: { title: 'Members' } },
        { properties: { title: 'MonthlySummary' } },
      ],
    }),
  });
  return (await res.json()) as SpreadsheetMetadata;
}

function hexToSheetsColor(hex: string) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return { red: r, green: g, blue: b };
}

function buildSheetTableValues(centerName: string, table: SyncedTableModel): (string | number)[][] {
  const colCount = Math.max(1, table.columns.length);
  const bannerRow = [centerName, ...new Array(colCount - 1).fill('')];
  const subtitleRow = [
    `${table.title} — ${table.subtitle}`,
    ...new Array(colCount - 1).fill(''),
  ];
  const spacerRow = new Array(colCount).fill('');
  const headerRow = table.columns.map((c) => c.header);
  const rows: (string | number)[][] = [
    bannerRow,
    subtitleRow,
    spacerRow,
    headerRow,
    ...table.rows,
  ];
  if (table.totalsRow && table.rows.length > 0) {
    rows.push(table.totalsRow);
  }
  return rows;
}

function buildSheetFormattingRequests(sheetId: number, table: SyncedTableModel): Record<string, unknown>[] {
  const colCount = Math.max(1, table.columns.length);
  const hasTotals = Boolean(table.totalsRow && table.rows.length > 0);
  const headerRowIdx = 3; // 0-indexed row 4
  const dataStartIdx = 4;
  const dataEndIdx = dataStartIdx + table.rows.length;
  const totalEndIdx = hasTotals ? dataEndIdx + 1 : dataEndIdx;

  const midnightNavy = hexToSheetsColor('14243A');
  const royalNavy = hexToSheetsColor('203B5B');
  const goldAccent = hexToSheetsColor('C6A15B');
  const lightGoldText = hexToSheetsColor('E7D5AC');
  const champagneGold = hexToSheetsColor('F3E7CC');
  const zebraLight = hexToSheetsColor('F8FAFC');
  const white = hexToSheetsColor('FFFFFF');
  const slateBorder = hexToSheetsColor('CBD5E1');
  const darkText = hexToSheetsColor('0F172A');

  const requests: Record<string, unknown>[] = [
    // Reset prior merges on top rows safely
    {
      unmergeCells: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: colCount },
      },
    },
    // Merge Banner (Row 1) and Metadata (Row 2)
    {
      mergeCells: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: colCount },
        mergeType: 'MERGE_ALL',
      },
    },
    {
      mergeCells: {
        range: { sheetId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: colCount },
        mergeType: 'MERGE_ALL',
      },
    },
    // Freeze top 4 rows (Banner + Metadata + Spacer + Column Headers)
    {
      updateSheetProperties: {
        properties: {
          sheetId,
          gridProperties: { frozenRowCount: 4 },
        },
        fields: 'gridProperties.frozenRowCount',
      },
    },
    // Clear existing formatting/borders/fills before applying clean institutional template
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: Math.max(totalEndIdx + 5, 50), startColumnIndex: 0, endColumnIndex: colCount + 2 },
        cell: {
          userEnteredFormat: {
            backgroundColor: white,
            textFormat: { bold: false, fontSize: 10, foregroundColor: darkText },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    },
    // Row 1 Banner styling
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: colCount },
        cell: {
          userEnteredFormat: {
            backgroundColor: midnightNavy,
            textFormat: { foregroundColor: lightGoldText, bold: true, fontSize: 12 },
            verticalAlignment: 'MIDDLE',
            horizontalAlignment: 'LEFT',
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment,horizontalAlignment)',
      },
    },
    // Row 2 Metadata subtitle styling
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: colCount },
        cell: {
          userEnteredFormat: {
            backgroundColor: royalNavy,
            textFormat: { foregroundColor: white, bold: true, fontSize: 9 },
            verticalAlignment: 'MIDDLE',
            horizontalAlignment: 'LEFT',
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment,horizontalAlignment)',
      },
    },
    // Row 4 Column Header styling
    {
      repeatCell: {
        range: { sheetId, startRowIndex: headerRowIdx, endRowIndex: headerRowIdx + 1, startColumnIndex: 0, endColumnIndex: colCount },
        cell: {
          userEnteredFormat: {
            backgroundColor: midnightNavy,
            textFormat: { foregroundColor: white, bold: true, fontSize: 10 },
            verticalAlignment: 'MIDDLE',
            wrapStrategy: 'WRAP',
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment,wrapStrategy)',
      },
    },
    // Gold underline under header row
    {
      updateBorders: {
        range: { sheetId, startRowIndex: headerRowIdx, endRowIndex: headerRowIdx + 1, startColumnIndex: 0, endColumnIndex: colCount },
        bottom: { style: 'SOLID_MEDIUM', color: goldAccent },
      },
    },
  ];

  // Apply zebra rows, number formatting, and thin borders for data rows
  if (table.rows.length > 0) {
    requests.push({
      updateBorders: {
        range: { sheetId, startRowIndex: dataStartIdx, endRowIndex: dataEndIdx, startColumnIndex: 0, endColumnIndex: colCount },
        top: { style: 'SOLID', color: slateBorder },
        bottom: { style: 'SOLID', color: slateBorder },
        left: { style: 'SOLID', color: slateBorder },
        right: { style: 'SOLID', color: slateBorder },
        innerHorizontal: { style: 'SOLID', color: slateBorder },
        innerVertical: { style: 'SOLID', color: slateBorder },
      },
    });

    for (let i = 0; i < table.rows.length; i += 2) {
      if (i + 1 < table.rows.length) {
        requests.push({
          repeatCell: {
            range: {
              sheetId,
              startRowIndex: dataStartIdx + i + 1,
              endRowIndex: dataStartIdx + i + 2,
              startColumnIndex: 0,
              endColumnIndex: colCount,
            },
            cell: {
              userEnteredFormat: { backgroundColor: zebraLight },
            },
            fields: 'userEnteredFormat.backgroundColor',
          },
        });
      }
    }

    // Apply numeric alignments & currency/number formats per column
    table.columns.forEach((colDef, colIdx) => {
      if (colDef.type === 'text') return;
      const pattern =
        colDef.type === 'currency' ? '#,##0.00' : colDef.type === 'percent' ? '0.0' : '#,##0';
      requests.push({
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: dataStartIdx,
            endRowIndex: totalEndIdx,
            startColumnIndex: colIdx,
            endColumnIndex: colIdx + 1,
          },
          cell: {
            userEnteredFormat: {
              horizontalAlignment: 'RIGHT',
              numberFormat: { type: 'NUMBER', pattern },
            },
          },
          fields: 'userEnteredFormat(horizontalAlignment,numberFormat)',
        },
      });
    });

    // Basic filter on header + data rows
    requests.push({
      setBasicFilter: {
        filter: {
          range: {
            sheetId,
            startRowIndex: headerRowIdx,
            endRowIndex: dataEndIdx,
            startColumnIndex: 0,
            endColumnIndex: colCount,
          },
        },
      },
    });
  }

  // Style TOTAL row in Champagne Gold
  if (hasTotals) {
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: dataEndIdx, endRowIndex: dataEndIdx + 1, startColumnIndex: 0, endColumnIndex: colCount },
        cell: {
          userEnteredFormat: {
            backgroundColor: champagneGold,
            textFormat: { foregroundColor: midnightNavy, bold: true, fontSize: 10 },
            verticalAlignment: 'MIDDLE',
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)',
      },
    });
    requests.push({
      updateBorders: {
        range: { sheetId, startRowIndex: dataEndIdx, endRowIndex: dataEndIdx + 1, startColumnIndex: 0, endColumnIndex: colCount },
        top: { style: 'SOLID_MEDIUM', color: midnightNavy },
        bottom: { style: 'DOUBLE', color: midnightNavy },
      },
    });
  }

  // Auto-resize columns cleanly
  requests.push({
    autoResizeDimensions: {
      dimensions: {
        sheetId,
        dimension: 'COLUMNS',
        startIndex: 0,
        endIndex: colCount,
      },
    },
  });

  return requests;
}

export async function syncToGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  data: {
    members: Member[];
    pledges?: MonthlyPledge[];
    pledgeHistory?: PledgeHistoryEntry[];
    obligations?: MonthlyObligation[];
    contributions: Contribution[];
    centerSettings: CenterSetting;
    ethiopianYear: number;
  }
): Promise<SheetSyncResult> {
  // 1. Fetch spreadsheet metadata first (never assume sheet tab names)
  const metaRes = await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );
  let meta = (await metaRes.json()) as SpreadsheetMetadata;
  const existingTitles = new Set((meta.sheets || []).map((s) => s.properties?.title || ''));

  const requiredTabs = ['Contributions', 'Members', 'MonthlySummary'];
  const missingTabs = requiredTabs.filter((tab) => !existingTitles.has(tab));

  if (missingTabs.length > 0) {
    await workspaceFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: missingTabs.map((tabTitle) => ({
            addSheet: { properties: { title: tabTitle } },
          })),
        }),
      }
    );
    const refreshedMetaRes = await workspaceFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
      accessToken
    );
    meta = (await refreshedMetaRes.json()) as SpreadsheetMetadata;
  }

  // 2. Build unified synced report model (exact parity with Excel & CSV exports)
  const model = buildSyncedPeriodRangeReportModel({
    members: data.members,
    pledges: data.pledges || [],
    pledgeHistory: data.pledgeHistory || [],
    obligations: data.obligations || [],
    contributions: data.contributions,
    ethiopianYear: data.ethiopianYear,
    centerName: data.centerSettings.centerName,
    lang: 'en',
  });

  // 3. Clear target ranges cleanly before writing current snapshot
  await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ranges: ['Contributions!A1:AZ5000', 'Members!A1:AZ5000', 'MonthlySummary!A1:AZ500'],
      }),
    }
  );

  const contributionValues = buildSheetTableValues(model.centerName, model.paymentsLedgerTable);
  const memberValues = buildSheetTableValues(model.centerName, model.memberContributionsTable);
  const summaryValues = buildSheetTableValues(model.centerName, model.periodComparisonTable);

  await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: 'Contributions!A1', values: contributionValues },
          { range: 'Members!A1', values: memberValues },
          { range: 'MonthlySummary!A1', values: summaryValues },
        ],
      }),
    }
  );

  // 4. Apply professional table & header styling via Sheets batchUpdate
  const sheetIdByTitle = new Map<string, number>();
  (meta.sheets || []).forEach((s) => {
    if (s.properties?.title && typeof s.properties.sheetId === 'number') {
      sheetIdByTitle.set(s.properties.title, s.properties.sheetId);
    }
  });

  const formatRequests: Record<string, unknown>[] = [];
  const contribSheetId = sheetIdByTitle.get('Contributions');
  const membersSheetId = sheetIdByTitle.get('Members');
  const summarySheetId = sheetIdByTitle.get('MonthlySummary');

  if (typeof contribSheetId === 'number') {
    formatRequests.push(...buildSheetFormattingRequests(contribSheetId, model.paymentsLedgerTable));
  }
  if (typeof membersSheetId === 'number') {
    formatRequests.push(...buildSheetFormattingRequests(membersSheetId, model.memberContributionsTable));
  }
  if (typeof summarySheetId === 'number') {
    formatRequests.push(...buildSheetFormattingRequests(summarySheetId, model.periodComparisonTable));
  }

  if (formatRequests.length > 0) {
    try {
      await workspaceFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requests: formatRequests }),
        }
      );
    } catch {
      // Styling is additive; keep synced data success if a non-critical style call fails
    }
  }

  return {
    spreadsheetId: meta.spreadsheetId,
    spreadsheetUrl: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}`,
    title: meta.properties?.title || 'Al-Furqaan Ledger',
    syncedMembers: data.members.length,
    syncedContributions: data.contributions.length,
    syncedAt: new Date().toISOString(),
  };
}

/* ========================================================================== */
/* Gmail API                                                                  */
/* ========================================================================== */

function encodeBase64UrlUTF8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeRFC2047Subject(subject: string): string {
  const bytes = new TextEncoder().encode(subject);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export async function sendGmailMessage(
  accessToken: string,
  params: {
    to: string;
    subject: string;
    bodyText: string;
  }
): Promise<{ id: string; threadId?: string }> {
  const rawMime = [
    `To: ${params.to.trim()}`,
    `Subject: ${encodeRFC2047Subject(params.subject.trim())}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    (() => {
      const bytes = new TextEncoder().encode(params.bodyText);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      return btoa(binary);
    })(),
  ].join('\r\n');

  const res = await workspaceFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: encodeBase64UrlUTF8(rawMime) }),
  });

  return (await res.json()) as { id: string; threadId?: string };
}

export interface SentReceiptSummary {
  id: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
}

export async function listRecentAlFurqaanSentEmails(
  accessToken: string,
  maxResults = 6
): Promise<SentReceiptSummary[]> {
  const params = new URLSearchParams({
    q: 'in:sent ("Al-Furqaan" OR "ALF-REC")',
    maxResults: String(maxResults),
  });
  const listRes = await workspaceFetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
    accessToken
  );
  const listData = (await listRes.json()) as { messages?: { id: string }[] };
  const msgs = listData.messages || [];

  const details = await Promise.all(
    msgs.map(async (m) => {
      const msgRes = await workspaceFetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
        accessToken
      );
      const msgData = (await msgRes.json()) as {
        id: string;
        snippet?: string;
        payload?: { headers?: { name: string; value: string }[] };
      };
      const headers = msgData.payload?.headers || [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

      return {
        id: msgData.id,
        to: getHeader('To'),
        subject: getHeader('Subject') || '(No Subject)',
        date: getHeader('Date'),
        snippet: msgData.snippet || '',
      };
    })
  );

  return details;
}
