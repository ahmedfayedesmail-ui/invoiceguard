// Browser- & Node-compatible Claim Dossier generator (manifest JSON + OWASP-safe CSV + PDF 1.4 + Pure-JS STORE ZIP).
// Zero Node built-ins (no node:zlib, node:fs) so esbuild browser bundle works cleanly offline.

import { sha256 } from '../loop/sha256.js';
import { neutralizeCsvCell } from './csv-intake.js';
import { formatCentsToEur } from './rational.js';

const encoder = new TextEncoder();

// Standard IEEE 802.3 CRC32 table for pure-JS ZIP generation
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Bytes(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function makePureZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = typeof file.data === 'string' ? encoder.encode(file.data) : new Uint8Array(file.data);
    const crc = crc32Bytes(dataBytes);
    const size = dataBytes.length;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE (uncompressed)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, dataBytes);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    centralParts.push(cdh);
    offset += lfh.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const c of centralParts) centralSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) { out.set(p, pos); pos += p.length; }
  for (const c of centralParts) { out.set(c, pos); pos += c.length; }
  out.set(eocd, pos);
  return out;
}

function pdfEscape(str) {
  return String(str || '')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

// Build valid PDF 1.4 with multi-line Helvetica schedule and strict xref byte offsets.
export function buildClaimDossierPdfBytes({ officeSummary, results, cutoffDate, rulePackVersion }) {
  const lines = [
    'INVOICEGUARD PHASE 1 - SPANISH LATE-PAYMENT ENTITLEMENT AUDIT DOSSIER',
    'NOTICE: PRELIMINARY AUDIT SCHEDULE REQUIRING HUMAN PROFESSIONAL REVIEW.',
    'NOT AUTONOMOUS LEGAL ADVICE. BLOCKING CONVENTIONS DEC-01..DEC-11 APPLY.',
    `Office ID: ${officeSummary.office_id} | Rule Pack: ${rulePackVersion} | Cutoff: ${cutoffDate}`,
    `Clients: ${officeSummary.end_client_count} | Complete 12m Window: ${officeSummary.observation_window.complete_12m}`,
    `Verified Interest: EUR ${formatCentsToEur(officeSummary.verified_interest_cents)} | Verified Art.8 Fixed: EUR ${formatCentsToEur(officeSummary.verified_fixed_compensation_cents)}`,
    `Total Verified Entitlement: EUR ${formatCentsToEur(officeSummary.verified_entitlement_cents)} | Threshold EUR 500 Met: ${officeSummary.threshold_500_eur_met}`,
    `Potential / Review Exposure: EUR ${formatCentsToEur(officeSummary.potential_entitlement_cents)} (NEVER mixed with Verified)`,
    `Bank-Confirmed Recovered Cash: EUR ${formatCentsToEur(officeSummary.bank_confirmed_recovered_cash_cents)} | Non-Cash Settlement: EUR ${formatCentsToEur(officeSummary.non_cash_settlement_cents)}`,
    '--------------------------------------------------------------------------------',
  ];

  for (const r of results.slice(0, 45)) {
    const vTot = formatCentsToEur(r.monetary_values.total_verified_entitlement_cents);
    const pTot = formatCentsToEur(r.monetary_values.total_potential_entitlement_cents);
    lines.push(
      `${r.invoice_id} | ${r.classification.financial_state || 'NULL'}/${r.classification.operational_status} | Due:${r.due_date.date || '-'} | Ver:EUR ${vTot} | Pot:EUR ${pTot} | ${r.reason_codes[0] || ''}`
    );
  }
  if (results.length > 45) {
    lines.push(`... (${results.length - 45} additional rows included in schedule.csv and manifest.json)`);
  }

  // Paginate lines (52 lines per page)
  const pagesLines = [];
  for (let i = 0; i < lines.length; i += 50) pagesLines.push(lines.slice(i, i + 50));

  const objects = [];
  // 1: Catalog, 2: Pages placeholder, 3: Font
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(''); // slot for Pages obj 2
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  const pageIds = [];
  for (const pl of pagesLines) {
    const streamCmds = ['BT', '/F1 9 Tf', '40 760 Td', '13 TL'];
    pl.forEach((ln, idx) => {
      streamCmds.push(idx === 0 ? `(${pdfEscape(ln)}) Tj` : `T* (${pdfEscape(ln)}) Tj`);
    });
    streamCmds.push('ET');
    const streamStr = streamCmds.join('\n') + '\n';
    const contentId = objects.length + 1;
    const pageId = contentId + 1;
    objects.push(`${contentId} 0 obj\n<< /Length ${encoder.encode(streamStr).length} >>\nstream\n${streamStr}endstream\nendobj\n`);
    objects.push(`${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`);
    pageIds.push(`${pageId} 0 R`);
  }

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageIds.join(' ')}] /Count ${pageIds.length} >>\nendobj\n`;

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }
  const xrefPos = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return encoder.encode(pdf);
}

function serializeBigIntJson(value) {
  return JSON.stringify(
    value,
    (_k, v) => (typeof v === 'bigint' ? v.toString() : v),
    2
  );
}

export function buildClaimDossierPackage({ engineOutput, officeAggregation, options = {} }) {
  const tStart = Date.now();
  if (options.humanReviewConfirmed !== true) {
    throw new Error('HUMAN_REVIEW_CONFIRMATION_REQUIRED: Review and confirm preliminary findings before generating external Claim Dossier.');
  }
  const officeId = options.office_id || officeAggregation.offices[0]?.office_id || 'OFF-LOCAL-01';
  const officeSummary = officeAggregation.offices_by_id[officeId];
  if (!officeSummary) {
    throw new Error(`OFFICE_NOT_FOUND:${officeId}`);
  }
  const officeResults = engineOutput.invoice_results.filter((r) => r.office_id === officeId);

  const csvHeader = [
    'entitlement_id', 'office_id', 'end_client_id', 'invoice_id', 'invoice_number',
    'financial_state', 'operational_status', 'due_date', 'due_date_source',
    'verified_interest_eur', 'verified_fixed_40_eur', 'verified_total_eur',
    'potential_interest_eur', 'potential_fixed_40_eur', 'potential_total_eur',
    'bank_cash_recovered_eur', 'non_cash_settlement_eur', 'exact_interest_6dp',
    'reason_codes', 'limitation_flag', 'calculation_hash',
  ];
  const csvRows = officeResults.map((r) => [
    r.entitlement_id,
    r.office_id,
    r.end_client_id,
    r.invoice_id,
    r.invoice_number,
    r.classification.financial_state || 'NULL',
    r.classification.operational_status,
    r.due_date.date || '',
    r.due_date.source || '',
    formatCentsToEur(r.monetary_values.verified_interest_cents),
    formatCentsToEur(r.fixed_compensation.verified_fixed_compensation_cents),
    formatCentsToEur(r.monetary_values.total_verified_entitlement_cents),
    formatCentsToEur(r.monetary_values.potential_interest_cents),
    formatCentsToEur(r.fixed_compensation.potential_fixed_compensation_cents),
    formatCentsToEur(r.monetary_values.total_potential_entitlement_cents),
    formatCentsToEur(r.monetary_values.bank_cash_recovered_cents),
    formatCentsToEur(r.monetary_values.non_cash_settlement_cents),
    r.monetary_values.exact_total_eur_6dp,
    r.reason_codes.join(';'),
    r.limitation_notice ? 'GT_1095D_ADVISORY' : 'NONE',
    r.evidence_record.calculation_hash,
  ].map(neutralizeCsvCell).map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','));
  const scheduleCsv = [csvHeader.join(','), ...csvRows].join('\n') + '\n';

  const manifestObj = {
    schema_version: '1.1.0',
    human_review_confirmed: true,
    legal_disclaimer: 'PRELIMINARY AUDIT SCHEDULE — Requires qualified human accountant/legal review before issuing any external demand. Not autonomous legal advice.',
    rule_pack_version: engineOutput.rule_pack_version,
    calculation_cutoff_date: engineOutput.calculation_cutoff_date,
    office_summary: officeSummary,
    entitlements: officeResults,
  };
  const manifestJson = serializeBigIntJson(manifestObj) + '\n';
  const manifestSha256 = sha256(manifestJson);

  const pdfBytes = buildClaimDossierPdfBytes({
    officeSummary,
    results: officeResults,
    cutoffDate: engineOutput.calculation_cutoff_date,
    rulePackVersion: engineOutput.rule_pack_version,
  });

  const zipBytes = makePureZip([
    { name: 'manifest.json', data: manifestJson },
    { name: 'schedule.csv', data: scheduleCsv },
    { name: 'claim_dossier.pdf', data: pdfBytes },
  ]);

  return {
    office_id: officeId,
    manifest_json: manifestJson,
    manifest_sha256: manifestSha256,
    schedule_csv: scheduleCsv,
    pdf_bytes: pdfBytes,
    zip_bytes: zipBytes,
    claim_dossier_prep_ms: Date.now() - tStart,
  };
}
