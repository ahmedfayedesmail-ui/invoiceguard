// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Supplier communication and control-digest draft generation (EN / ES / AR).
//
// WHAT THIS MODULE DOES
// Turns reconciled, evidence-linked records into human-reviewable DRAFT
// documents: supplier reconciliation packs, statement clarification requests,
// credit-note and overpayment inquiries, formal claim letters built strictly on
// verified source records, and internal continuous-control digests.
//
// WHAT THIS MODULE NEVER DOES
// - It never sends, queues, schedules or transmits anything. Every output is a
//   local draft with transmission = NONE_REQUIRES_HUMAN_SEND.
// - It never asserts a legal right, contractual entitlement, penalty, interest
//   claim or allegation of wrongdoing. Free text containing such claims is
//   rejected rather than silently emitted.
// - It never states a supplier owes money. It states what our records show,
//   what does not agree, and what clarification we request.
// - It never mixes scopes. Every included record is scope-checked, and a
//   supplier-facing document contains one supplier's items only.
//
// ASSERTION DISCIPLINE
// Every line in a supplier-facing document is classified as exactly one of:
//   CONFIRMED_FACT_OUR_RECORDS  - taken verbatim from our own source records
//   UNRESOLVED_DISCREPANCY      - a difference neither side has explained yet
//   REQUESTED_CLARIFICATION     - an explicit question to the supplier
// The rendered document keeps these in separate, labelled sections so a reader
// can never mistake an open difference for an agreed balance.

import {
  assertScopeIsolation,
  normalizeScope,
  optionalText,
  stableRecoveryId,
} from './contracts.js';

export const COMMUNICATION_KIND = Object.freeze({
  SUPPLIER_RECONCILIATION_PACK: 'SUPPLIER_RECONCILIATION_PACK',
  STATEMENT_CLARIFICATION_REQUEST: 'STATEMENT_CLARIFICATION_REQUEST',
  CREDIT_NOTE_INQUIRY: 'CREDIT_NOTE_INQUIRY',
  OVERPAYMENT_INQUIRY: 'OVERPAYMENT_INQUIRY',
  FORMAL_CLAIM_LETTER: 'FORMAL_CLAIM_LETTER',
  CONTINUOUS_CONTROL_DIGEST: 'CONTINUOUS_CONTROL_DIGEST',
});

export const ASSERTION_CLASS = Object.freeze({
  CONFIRMED_FACT_OUR_RECORDS: 'CONFIRMED_FACT_OUR_RECORDS',
  UNRESOLVED_DISCREPANCY: 'UNRESOLVED_DISCREPANCY',
  REQUESTED_CLARIFICATION: 'REQUESTED_CLARIFICATION',
});

export const COMMUNICATION_STATUS = Object.freeze({
  DRAFT_REQUIRES_HUMAN_REVIEW: 'DRAFT_REQUIRES_HUMAN_REVIEW',
});

export const COMMUNICATION_DIRECTION = Object.freeze({
  OUTBOUND_SUPPLIER_DRAFT: 'OUTBOUND_SUPPLIER_DRAFT',
  INTERNAL_DOCUMENT: 'INTERNAL_DOCUMENT',
});

export const SUPPORTED_COMMUNICATION_LOCALES = Object.freeze([
  'en',
  'es',
  'ar',
]);

const RTL_LOCALES = new Set(['ar']);

const DECIMAL_SEPARATOR = Object.freeze({
  en: '.',
  es: ',',
  ar: '.',
});

function fail(code, detail = '') {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  throw error;
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) {
    return value;
  }

  for (const child of Object.values(value)) {
    deepFreeze(child);
  }

  return Object.freeze(value);
}

function requiredText(value, code) {
  const text = optionalText(value);

  if (!text) {
    fail(code);
  }

  return text;
}

function normalizeIsoInstant(value, code) {
  const text = requiredText(value, code);
  const parsed = Date.parse(
    text.length === 10 ? `${text}T00:00:00.000Z` : text,
  );

  if (!Number.isFinite(parsed)) {
    fail(code, text);
  }

  return new Date(parsed).toISOString();
}

export function normalizeCommunicationLocale(locale) {
  const text = String(locale || 'en')
    .trim()
    .toLowerCase()
    .replace('_', '-');
  const base = text.split('-')[0];

  return SUPPORTED_COMMUNICATION_LOCALES.includes(base) ? base : 'en';
}

export function isRtlCommunicationLocale(locale) {
  return RTL_LOCALES.has(normalizeCommunicationLocale(locale));
}

// Exact money rendering. No binary floating point, no FX, currency scale
// preserved from the amount snapshot (default 2 only when no scale is carried).
export function formatExactMoney(amount, locale = 'en') {
  if (!amount || !amount.currency) {
    return '—';
  }

  const normalizedLocale = normalizeCommunicationLocale(locale);
  const scale = Number.isSafeInteger(amount.scale)
    ? amount.scale
    : Number.isSafeInteger(amount.minorUnitScale)
      ? amount.minorUnitScale
      : 2;
  const minor = BigInt(amount.amountMinor);
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const divisor = 10n ** BigInt(scale);
  const major = absolute / divisor;
  const fraction = absolute % divisor;
  const fractionText =
    scale > 0
      ? `${DECIMAL_SEPARATOR[normalizedLocale]}${fraction
          .toString()
          .padStart(scale, '0')}`
      : '';

  return `${negative ? '-' : ''}${major.toString()}${fractionText} ${amount.currency}`;
}

const STRINGS = Object.freeze({
  en: Object.freeze({
    'doc.preparedOn': 'Prepared on',
    'doc.ourReference': 'Our reference',
    'doc.supplierAccount': 'Supplier account',
    'doc.period': 'Period',
    'doc.draftNotice':
      'DRAFT — not sent. This document was prepared locally from our own records and requires human review before any communication is sent.',
    'doc.integrityNotice':
      'Evidence references identify our source files and rows. A content hash proves file integrity only; it does not authenticate the originating system.',
    'doc.noLegalClaimNotice':
      'This document records differences between our records and the information available to us. It makes no legal determination and asserts no contractual entitlement.',
    'doc.sectionConfirmed': 'What our records show',
    'doc.sectionUnresolved': 'Differences we could not resolve',
    'doc.sectionRequested': 'Clarification we are requesting',
    'doc.sectionEvidence': 'Evidence appendix',
    'doc.none': 'No items in this section.',
    'doc.evidenceLine': 'Source: {source}{row}{hash}',
    'doc.row': ', row {row}',
    'doc.hash': ', sha256 {hash}',
    'doc.closing':
      'Please confirm the items above or send the supporting documents so we can complete the reconciliation.',
    'doc.contact':
      'Reply to this message to confirm, correct or query any line above.',

    'pack.subject':
      'Supplier account reconciliation — {supplier} — {period}',
    'pack.intro':
      'We have reconciled your account against our purchase ledger, payment records and the supporting documents available to us. The sections below separate what our records confirm, what does not agree, and what we are asking you to clarify.',
    'pack.balanceOurRecords': 'Balance per our records',
    'pack.balanceStatement': 'Balance per your statement',
    'pack.balanceDifference': 'Unexplained difference',
    'pack.balanceNotAvailable':
      'A statement balance was not available to us for this period, so no balance comparison is shown.',
    'pack.coverageNotice':
      'Reconciliation coverage for this period: {coverage}.',

    'clarification.subject':
      'Statement clarification request — {supplier} — {period}',
    'clarification.intro':
      'While reconciling your statement for this period we found lines we cannot match to our records. We are not disputing these lines; we need the supporting detail to match them correctly.',
    'clarification.ask':
      'Please send the invoice, credit note or remittance detail for each line listed under “Clarification we are requesting”.',

    'credit.subject':
      'Credit note query — {supplier} — {reference}',
    'credit.intro':
      'Our records show a credit that is either not posted in our ledger or not applied against an open item. We would like to confirm its current status with you.',
    'credit.ask':
      'Please confirm whether the credit below has been issued, its document number and date, and the invoices it was intended to offset.',

    'overpayment.subject':
      'Payment allocation query — {supplier} — {reference}',
    'overpayment.intro':
      'Our payment records show an amount that we cannot allocate to an open obligation on your account. We would like to agree the correct allocation with you.',
    'overpayment.ask':
      'Please confirm how the payment below was applied on your side, or advise the correct allocation.',

    'claim.subject':
      'Request for credit — {supplier} — {reference}',
    'claim.intro':
      'Following our reconciliation we are requesting a credit for the amount set out below. The request is based only on the source records listed in the evidence appendix.',
    'claim.basisHeading': 'Basis for the request',
    'claim.basisFromRecords':
      'The request is based on the following records held by us: {records}.',
    'claim.basisTermsReference':
      'Represented commercial terms referenced: {terms} (source: {termsEvidence}).',
    'claim.noTermsNotice':
      'No verified contractual terms were available to us for this item, so the request is based on our source records alone.',
    'claim.ask':
      'Please review the request and confirm whether you accept it, in full or in part, or provide the documents that support a different position.',
    'claim.statusNotice':
      'This is a request for review and agreement. It does not assert a legal claim and does not represent any amount as accepted or recovered.',

    'digest.title': 'Financial control digest',
    'digest.runHeading': 'Control run',
    'digest.mode': 'Monitoring mode',
    'digest.trigger': 'Trigger',
    'digest.newHeading': 'New findings since the previous run',
    'digest.changedHeading': 'Findings that changed',
    'digest.persistingHeading': 'Findings still open',
    'digest.clearedHeading': 'Findings cleared',
    'digest.recurringHeading': 'Recurring patterns',
    'digest.actionsHeading': 'Suggested next actions for review',
    'digest.internalNotice':
      'Internal document. It contains control findings for this client scope only and must not be sent to a supplier.',
    'digest.noRealTime':
      'This engine runs on demand. No real-time monitoring is claimed unless a real event source is connected.',
    'digest.recurringLine':
      '{domain} — {supplier} — seen in {count} runs (first {first}, last {last})',
    'digest.findingLine': '[{severity}] {domain} — {description}',
    'digest.actionLine': '{title}: {action}',
  }),

  es: Object.freeze({
    'doc.preparedOn': 'Preparado el',
    'doc.ourReference': 'Nuestra referencia',
    'doc.supplierAccount': 'Cuenta de proveedor',
    'doc.period': 'Periodo',
    'doc.draftNotice':
      'BORRADOR — no enviado. Este documento se ha preparado localmente a partir de nuestros propios registros y requiere revisión humana antes de enviar cualquier comunicación.',
    'doc.integrityNotice':
      'Las referencias de evidencia identifican nuestros archivos y filas de origen. Un hash de contenido prueba únicamente la integridad del archivo; no autentica el sistema de origen.',
    'doc.noLegalClaimNotice':
      'Este documento recoge diferencias entre nuestros registros y la información disponible. No realiza ninguna determinación legal ni afirma ningún derecho contractual.',
    'doc.sectionConfirmed': 'Lo que muestran nuestros registros',
    'doc.sectionUnresolved': 'Diferencias que no hemos podido resolver',
    'doc.sectionRequested': 'Aclaración que solicitamos',
    'doc.sectionEvidence': 'Anexo de evidencia',
    'doc.none': 'No hay partidas en esta sección.',
    'doc.evidenceLine': 'Origen: {source}{row}{hash}',
    'doc.row': ', fila {row}',
    'doc.hash': ', sha256 {hash}',
    'doc.closing':
      'Le agradeceríamos que confirme las partidas anteriores o nos envíe los documentos justificativos para completar la conciliación.',
    'doc.contact':
      'Responda a este mensaje para confirmar, corregir o consultar cualquier línea anterior.',

    'pack.subject':
      'Conciliación de cuenta de proveedor — {supplier} — {period}',
    'pack.intro':
      'Hemos conciliado su cuenta con nuestro libro de compras, nuestros registros de pago y los documentos justificativos disponibles. Las secciones siguientes separan lo que confirman nuestros registros, lo que no coincide y lo que le pedimos que aclare.',
    'pack.balanceOurRecords': 'Saldo según nuestros registros',
    'pack.balanceStatement': 'Saldo según su extracto',
    'pack.balanceDifference': 'Diferencia no explicada',
    'pack.balanceNotAvailable':
      'No dispusimos de un saldo de extracto para este periodo, por lo que no se muestra comparación de saldos.',
    'pack.coverageNotice':
      'Cobertura de la conciliación de este periodo: {coverage}.',

    'clarification.subject':
      'Solicitud de aclaración de extracto — {supplier} — {period}',
    'clarification.intro':
      'Al conciliar su extracto de este periodo encontramos líneas que no podemos casar con nuestros registros. No estamos rechazando esas líneas; necesitamos el detalle justificativo para casarlas correctamente.',
    'clarification.ask':
      'Le rogamos que nos envíe la factura, el abono o el detalle de remesa de cada línea indicada en «Aclaración que solicitamos».',

    'credit.subject': 'Consulta sobre abono — {supplier} — {reference}',
    'credit.intro':
      'Nuestros registros muestran un abono que no está contabilizado en nuestro libro o no está aplicado a una partida abierta. Queremos confirmar su situación actual con ustedes.',
    'credit.ask':
      'Confírmenos si el abono indicado ha sido emitido, su número y fecha de documento, y las facturas a las que debía aplicarse.',

    'overpayment.subject':
      'Consulta sobre aplicación de pago — {supplier} — {reference}',
    'overpayment.intro':
      'Nuestros registros de pago muestran un importe que no podemos aplicar a una obligación abierta de su cuenta. Queremos acordar con ustedes la aplicación correcta.',
    'overpayment.ask':
      'Confírmenos cómo se aplicó el pago indicado en su contabilidad o indíquenos la aplicación correcta.',

    'claim.subject': 'Solicitud de abono — {supplier} — {reference}',
    'claim.intro':
      'Tras nuestra conciliación solicitamos un abono por el importe indicado a continuación. La solicitud se basa únicamente en los registros de origen recogidos en el anexo de evidencia.',
    'claim.basisHeading': 'Base de la solicitud',
    'claim.basisFromRecords':
      'La solicitud se basa en los siguientes registros en nuestro poder: {records}.',
    'claim.basisTermsReference':
      'Condiciones comerciales representadas de referencia: {terms} (origen: {termsEvidence}).',
    'claim.noTermsNotice':
      'No dispusimos de condiciones contractuales verificadas para esta partida, por lo que la solicitud se basa únicamente en nuestros registros de origen.',
    'claim.ask':
      'Le rogamos que revise la solicitud y confirme si la acepta, total o parcialmente, o nos facilite los documentos que respalden otra posición.',
    'claim.statusNotice':
      'Se trata de una solicitud de revisión y acuerdo. No constituye una reclamación legal ni representa ningún importe como aceptado o recuperado.',

    'digest.title': 'Resumen de control financiero',
    'digest.runHeading': 'Ejecución de control',
    'digest.mode': 'Modo de supervisión',
    'digest.trigger': 'Disparador',
    'digest.newHeading': 'Nuevos hallazgos desde la ejecución anterior',
    'digest.changedHeading': 'Hallazgos que han cambiado',
    'digest.persistingHeading': 'Hallazgos aún abiertos',
    'digest.clearedHeading': 'Hallazgos resueltos',
    'digest.recurringHeading': 'Patrones recurrentes',
    'digest.actionsHeading': 'Acciones sugeridas para revisión',
    'digest.internalNotice':
      'Documento interno. Contiene hallazgos de control solo de este ámbito de cliente y no debe enviarse a un proveedor.',
    'digest.noRealTime':
      'Este motor se ejecuta bajo demanda. No se afirma supervisión en tiempo real salvo que exista una fuente de eventos real conectada.',
    'digest.recurringLine':
      '{domain} — {supplier} — visto en {count} ejecuciones (primera {first}, última {last})',
    'digest.findingLine': '[{severity}] {domain} — {description}',
    'digest.actionLine': '{title}: {action}',
  }),

  ar: Object.freeze({
    'doc.preparedOn': 'أُعد بتاريخ',
    'doc.ourReference': 'مرجعنا',
    'doc.supplierAccount': 'حساب المورد',
    'doc.period': 'الفترة',
    'doc.draftNotice':
      'مسودة — لم تُرسل. أُعد هذا المستند محلياً من سجلاتنا ويتطلب مراجعة بشرية قبل إرسال أي مراسلة.',
    'doc.integrityNotice':
      'تشير مراجع الأدلة إلى ملفاتنا وصفوفها المصدرية. وبصمة المحتوى تثبت سلامة الملف فقط ولا تثبت صحة مصدره.',
    'doc.noLegalClaimNotice':
      'يوثق هذا المستند الفروق بين سجلاتنا والمعلومات المتاحة لدينا. ولا يتضمن أي تكييف قانوني ولا يؤكد أي حق تعاقدي.',
    'doc.sectionConfirmed': 'ما تُظهره سجلاتنا',
    'doc.sectionUnresolved': 'فروق لم نتمكن من تسويتها',
    'doc.sectionRequested': 'الإيضاحات المطلوبة',
    'doc.sectionEvidence': 'ملحق الأدلة',
    'doc.none': 'لا توجد بنود في هذا القسم.',
    'doc.evidenceLine': 'المصدر: {source}{row}{hash}',
    'doc.row': '، الصف {row}',
    'doc.hash': '، sha256 {hash}',
    'doc.closing':
      'نرجو تأكيد البنود أعلاه أو إرسال المستندات المؤيدة لاستكمال التسوية.',
    'doc.contact':
      'يرجى الرد على هذه الرسالة لتأكيد أي بند أعلاه أو تصحيحه أو الاستفسار عنه.',

    'pack.subject': 'تسوية حساب المورد — {supplier} — {period}',
    'pack.intro':
      'قمنا بتسوية حسابكم مقابل دفتر المشتريات لدينا وسجلات المدفوعات والمستندات المؤيدة المتاحة. وتفصل الأقسام التالية بين ما تؤكده سجلاتنا، وما لا يتطابق، وما نطلب إيضاحه.',
    'pack.balanceOurRecords': 'الرصيد وفق سجلاتنا',
    'pack.balanceStatement': 'الرصيد وفق كشفكم',
    'pack.balanceDifference': 'فرق غير مُفسر',
    'pack.balanceNotAvailable':
      'لم يتوفر لدينا رصيد كشف لهذه الفترة، لذلك لا تظهر مقارنة أرصدة.',
    'pack.coverageNotice': 'تغطية التسوية لهذه الفترة: {coverage}.',

    'clarification.subject': 'طلب إيضاح بشأن الكشف — {supplier} — {period}',
    'clarification.intro':
      'أثناء تسوية كشفكم لهذه الفترة وجدنا بنوداً يتعذر مطابقتها مع سجلاتنا. ولا نعترض على هذه البنود، بل نحتاج التفاصيل المؤيدة لمطابقتها بشكل صحيح.',
    'clarification.ask':
      'نرجو إرسال الفاتورة أو الإشعار الدائن أو تفاصيل الحوالة لكل بند مدرج ضمن «الإيضاحات المطلوبة».',

    'credit.subject': 'استفسار عن إشعار دائن — {supplier} — {reference}',
    'credit.intro':
      'تُظهر سجلاتنا إشعاراً دائناً غير مقيد في دفترنا أو غير مطبق على بند مفتوح، ونود تأكيد وضعه الحالي معكم.',
    'credit.ask':
      'نرجو تأكيد ما إذا كان الإشعار أدناه قد صدر، ورقمه وتاريخه، والفواتير التي كان مخصصاً لتسويتها.',

    'overpayment.subject': 'استفسار عن تخصيص دفعة — {supplier} — {reference}',
    'overpayment.intro':
      'تُظهر سجلات المدفوعات لدينا مبلغاً يتعذر تخصيصه لالتزام مفتوح على حسابكم، ونود الاتفاق معكم على التخصيص الصحيح.',
    'overpayment.ask':
      'نرجو تأكيد كيفية تطبيق الدفعة أدناه لديكم أو إفادتنا بالتخصيص الصحيح.',

    'claim.subject': 'طلب إشعار دائن — {supplier} — {reference}',
    'claim.intro':
      'بعد التسوية نطلب إشعاراً دائناً بالمبلغ الموضح أدناه. ويستند الطلب فقط إلى السجلات المصدرية المدرجة في ملحق الأدلة.',
    'claim.basisHeading': 'أساس الطلب',
    'claim.basisFromRecords':
      'يستند الطلب إلى السجلات التالية الموجودة لدينا: {records}.',
    'claim.basisTermsReference':
      'الشروط التجارية الممثلة المشار إليها: {terms} (المصدر: {termsEvidence}).',
    'claim.noTermsNotice':
      'لم تتوفر لدينا شروط تعاقدية موثقة لهذا البند، لذلك يستند الطلب إلى سجلاتنا المصدرية فقط.',
    'claim.ask':
      'نرجو مراجعة الطلب وإفادتنا بقبوله كلياً أو جزئياً، أو تزويدنا بالمستندات التي تدعم موقفاً مختلفاً.',
    'claim.statusNotice':
      'هذا طلب للمراجعة والاتفاق، وليس مطالبة قانونية، ولا يمثل أي مبلغ كمقبول أو مسترد.',

    'digest.title': 'ملخص الرقابة المالية',
    'digest.runHeading': 'دورة الرقابة',
    'digest.mode': 'نمط المتابعة',
    'digest.trigger': 'المُشغّل',
    'digest.newHeading': 'نتائج جديدة منذ الدورة السابقة',
    'digest.changedHeading': 'نتائج تغيّرت',
    'digest.persistingHeading': 'نتائج ما زالت مفتوحة',
    'digest.clearedHeading': 'نتائج أُغلقت',
    'digest.recurringHeading': 'أنماط متكررة',
    'digest.actionsHeading': 'إجراءات مقترحة للمراجعة',
    'digest.internalNotice':
      'مستند داخلي يتضمن نتائج رقابية لنطاق هذا العميل فقط ولا يجوز إرساله إلى مورد.',
    'digest.noRealTime':
      'يعمل هذا المحرك عند الطلب. ولا يُدّعى وجود متابعة لحظية ما لم تتصل مصدر أحداث حقيقي.',
    'digest.recurringLine':
      '{domain} — {supplier} — ظهر في {count} دورات (الأولى {first}، الأخيرة {last})',
    'digest.findingLine': '[{severity}] {domain} — {description}',
    'digest.actionLine': '{title}: {action}',
  }),
});

function translator(locale) {
  const normalized = normalizeCommunicationLocale(locale);
  const selected = STRINGS[normalized];
  const fallback = STRINGS.en;

  return function translate(key, variables = {}) {
    const template = selected[key] ?? fallback[key] ?? key;

    return String(template).replace(/\{([A-Za-z0-9_]+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(variables, name)
        ? String(variables[name])
        : '',
    );
  };
}

// Free text supplied by a human is allowed, but text that asserts a legal right,
// alleges wrongdoing or threatens consequences is rejected. The caller must
// rewrite it; the module does not silently strip it.
const UNSUPPORTED_CLAIM_PATTERNS = Object.freeze([
  /\bfraud(?:ulent)?\b/i,
  /\btheft\b/i,
  /\bbreach of contract\b/i,
  /\blegal action\b/i,
  /\blitigat(?:e|ion)\b/i,
  /\bsue\b/i,
  /\byou (?:are )?(?:legally )?(?:obliged|obligated|liable)\b/i,
  /\bpenalt(?:y|ies)\b/i,
  /\bstatutory interest\b/i,
  /\bwe will withhold\b/i,
  /\bfraude\b/i,
  /\bincumplimiento de contrato\b/i,
  /\bacciones legales\b/i,
  /\bdemandar\b/i,
  /\bestán obligados\b/i,
  /\bintereses de demora\b/i,
  /\bpenalizaci[oó]n\b/i,
  /احتيال/,
  /تزوير/,
  /إخلال بالعقد/,
  /إجراءات قانونية/,
  /مقاضاة/,
  /غرامة/,
  /فوائد تأخير/,
]);

export function scanForUnsupportedClaims(text) {
  const value = optionalText(text);

  if (!value) return Object.freeze([]);

  return Object.freeze(
    UNSUPPORTED_CLAIM_PATTERNS.filter((pattern) => pattern.test(value)).map(
      (pattern) => pattern.source,
    ),
  );
}

function assertNoUnsupportedClaims(text, field) {
  const violations = scanForUnsupportedClaims(text);

  if (violations.length > 0) {
    fail(
      'ERR_COMMUNICATION_UNSUPPORTED_LEGAL_CLAIM',
      `${field}: ${violations.join(', ')}`,
    );
  }

  return optionalText(text);
}

function normalizeEvidenceReference(reference) {
  if (!reference || typeof reference !== 'object') return null;

  const evidenceId = optionalText(reference.evidenceId);
  const sourceId = optionalText(reference.sourceId);
  const filename = optionalText(reference.filename);
  const lineId = optionalText(reference.lineId);

  if (!evidenceId && !sourceId && !filename && !lineId) return null;

  return Object.freeze({
    evidenceId,
    sourceId,
    filename,
    lineId,
    rowNumber: reference.rowNumber ?? null,
    sourceSha256: optionalText(reference.sourceSha256),
    sourceKind: optionalText(reference.sourceKind),
    integrityHashPresent:
      reference.integrityHashPresent === true ||
      Boolean(optionalText(reference.sourceSha256)),
    authenticityVerified: false,
  });
}

function normalizeEvidenceReferences(references) {
  const seen = new Set();
  const normalized = [];

  for (const reference of safeArray(references)) {
    const entry = normalizeEvidenceReference(reference);

    if (!entry) continue;

    const key = [
      entry.evidenceId,
      entry.sourceId,
      entry.filename,
      entry.lineId,
      entry.rowNumber,
    ].join('::');

    if (seen.has(key)) continue;

    seen.add(key);
    normalized.push(entry);
  }

  return Object.freeze(normalized);
}

function statementLine({
  assertionClass,
  text,
  amount = null,
  reference = null,
  documentDate = null,
  evidenceReferences = [],
}) {
  if (!Object.values(ASSERTION_CLASS).includes(assertionClass)) {
    fail('ERR_COMMUNICATION_ASSERTION_CLASS_INVALID', assertionClass);
  }

  const normalizedEvidence = normalizeEvidenceReferences(evidenceReferences);

  if (
    assertionClass === ASSERTION_CLASS.CONFIRMED_FACT_OUR_RECORDS &&
    normalizedEvidence.length === 0
  ) {
    fail('ERR_COMMUNICATION_CONFIRMED_FACT_REQUIRES_EVIDENCE', text);
  }

  return deepFreeze({
    assertionClass,
    text: requiredText(text, 'ERR_COMMUNICATION_STATEMENT_TEXT_REQUIRED'),
    amount,
    reference: optionalText(reference),
    documentDate: optionalText(documentDate),
    evidenceReferences: normalizedEvidence,
  });
}

function renderEvidenceAppendix(statements, t) {
  const lines = [];
  const seen = new Set();

  for (const statement of statements) {
    for (const reference of statement.evidenceReferences) {
      const source =
        reference.filename ||
        reference.sourceId ||
        reference.evidenceId ||
        reference.lineId ||
        '';
      const key = [source, reference.rowNumber, reference.sourceSha256].join('::');

      if (seen.has(key)) continue;

      seen.add(key);
      lines.push(
        t('doc.evidenceLine', {
          source,
          row:
            reference.rowNumber === null || reference.rowNumber === undefined
              ? ''
              : t('doc.row', { row: reference.rowNumber }),
          hash: reference.sourceSha256
            ? t('doc.hash', { hash: reference.sourceSha256 })
            : '',
        }),
      );
    }
  }

  return lines;
}

function renderStatementSection({ heading, statements, t, locale }) {
  const lines = [heading];

  if (statements.length === 0) {
    lines.push(`  ${t('doc.none')}`);

    return lines;
  }

  for (const statement of statements) {
    const parts = [statement.text];

    if (statement.reference) {
      parts.push(`(${statement.reference})`);
    }

    if (statement.documentDate) {
      parts.push(statement.documentDate);
    }

    if (statement.amount) {
      parts.push(formatExactMoney(statement.amount, locale));
    }

    lines.push(`  • ${parts.join(' — ')}`);
  }

  return lines;
}

function renderSupplierDocument({
  t,
  locale,
  subject,
  header,
  intro,
  statements,
  askLine,
  extraSections = [],
  notices,
}) {
  const confirmed = statements.filter(
    (statement) =>
      statement.assertionClass === ASSERTION_CLASS.CONFIRMED_FACT_OUR_RECORDS,
  );
  const unresolved = statements.filter(
    (statement) =>
      statement.assertionClass === ASSERTION_CLASS.UNRESOLVED_DISCREPANCY,
  );
  const requested = statements.filter(
    (statement) =>
      statement.assertionClass === ASSERTION_CLASS.REQUESTED_CLARIFICATION,
  );

  const lines = [
    subject,
    '',
    ...header,
    '',
    intro,
    '',
    ...renderStatementSection({
      heading: t('doc.sectionConfirmed'),
      statements: confirmed,
      t,
      locale,
    }),
    '',
    ...renderStatementSection({
      heading: t('doc.sectionUnresolved'),
      statements: unresolved,
      t,
      locale,
    }),
    '',
    ...renderStatementSection({
      heading: t('doc.sectionRequested'),
      statements: requested,
      t,
      locale,
    }),
  ];

  for (const section of extraSections) {
    lines.push('', section.heading, ...section.lines.map((line) => `  ${line}`));
  }

  const evidenceLines = renderEvidenceAppendix(statements, t);

  lines.push(
    '',
    t('doc.sectionEvidence'),
    ...(evidenceLines.length > 0
      ? evidenceLines.map((line) => `  ${line}`)
      : [`  ${t('doc.none')}`]),
    '',
    askLine,
    t('doc.closing'),
    t('doc.contact'),
    '',
    ...notices,
  );

  return lines.join('\n');
}

function baseDraft({
  scope,
  kind,
  locale,
  subject,
  bodyText,
  statements,
  supplierKey,
  supplierName,
  currencies,
  preparedAt,
  preparedByPrincipalId,
  relatedIds,
  limitations,
  direction = COMMUNICATION_DIRECTION.OUTBOUND_SUPPLIER_DRAFT,
}) {
  return deepFreeze({
    communicationDraftId: stableRecoveryId('COMMDRAFT', {
      scope,
      kind,
      locale,
      supplierKey,
      relatedIds,
      preparedAt,
    }),
    schemaVersion: '1.0.0',
    scope,
    kind,
    direction,
    locale,
    textDirection: isRtlCommunicationLocale(locale) ? 'rtl' : 'ltr',
    status: COMMUNICATION_STATUS.DRAFT_REQUIRES_HUMAN_REVIEW,
    transmission: 'NONE_REQUIRES_HUMAN_SEND',
    supplierKey: optionalText(supplierKey),
    supplierName: optionalText(supplierName),
    currencies: Object.freeze([...new Set(currencies.filter(Boolean))].sort()),
    subject,
    bodyText,
    statements: Object.freeze(statements),
    assertionCounts: deepFreeze({
      confirmedFacts: statements.filter(
        (statement) =>
          statement.assertionClass ===
          ASSERTION_CLASS.CONFIRMED_FACT_OUR_RECORDS,
      ).length,
      unresolvedDiscrepancies: statements.filter(
        (statement) =>
          statement.assertionClass === ASSERTION_CLASS.UNRESOLVED_DISCREPANCY,
      ).length,
      requestedClarifications: statements.filter(
        (statement) =>
          statement.assertionClass === ASSERTION_CLASS.REQUESTED_CLARIFICATION,
      ).length,
    }),
    evidenceReferences: normalizeEvidenceReferences(
      statements.flatMap((statement) => statement.evidenceReferences),
    ),
    preparedAt,
    preparedByPrincipalId,
    relatedIds: deepFreeze(relatedIds),
    limitations: Object.freeze(limitations),
  });
}

function supplierScopedItems({ scope, items, supplierKey, label }) {
  return safeArray(items).filter((item) => {
    if (item?.scope) {
      assertScopeIsolation(scope, item.scope, `${label} ${item.id || ''}`);
    }

    const itemSupplier = optionalText(item?.supplierKey);

    return !supplierKey || !itemSupplier || itemSupplier === supplierKey;
  });
}

function exceptionStatements({ exceptions, locale, t }) {
  return safeArray(exceptions).map((exception) => {
    const amount = exception.amount || exception.signedDifference || null;
    const classification =
      optionalText(exception.exceptionClass) || 'UNCLASSIFIED';
    const isQuestion =
      classification.includes('MISSING') ||
      classification.includes('NOT_ON_STATEMENT') ||
      classification.includes('UNALLOCATED');

    return statementLine({
      assertionClass: isQuestion
        ? ASSERTION_CLASS.REQUESTED_CLARIFICATION
        : ASSERTION_CLASS.UNRESOLVED_DISCREPANCY,
      text: classification,
      amount,
      reference:
        optionalText(exception.reference) ||
        optionalText(exception.normalizedReference),
      documentDate: optionalText(exception.documentDate),
      evidenceReferences: exception.evidence,
    });
  });
}

export function buildSupplierReconciliationPackDraft({
  scope,
  locale = 'en',
  supplierKey,
  supplierName = null,
  periodLabel = null,
  rollForward = null,
  exceptions = [],
  confirmedItems = [],
  coverageSummary = null,
  preparedAt,
  actor,
  contextNote = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedLocale = normalizeCommunicationLocale(locale);
  const t = translator(normalizedLocale);
  const normalizedSupplierKey = requiredText(
    supplierKey,
    'ERR_COMMUNICATION_SUPPLIER_KEY_REQUIRED',
  );
  const normalizedPreparedAt = normalizeIsoInstant(
    preparedAt,
    'ERR_COMMUNICATION_PREPARED_AT_REQUIRED_OR_INVALID',
  );
  const principalId = requiredText(
    actor?.principalId,
    'ERR_COMMUNICATION_ACTOR_REQUIRED',
  );
  const note = assertNoUnsupportedClaims(contextNote, 'contextNote');

  if (rollForward?.scope) {
    assertScopeIsolation(
      normalizedScope,
      rollForward.scope,
      `roll-forward ${rollForward.rollForwardId}`,
    );
  }

  const scopedExceptions = supplierScopedItems({
    scope: normalizedScope,
    items: exceptions,
    supplierKey: normalizedSupplierKey,
    label: 'exception',
  });
  const scopedConfirmed = supplierScopedItems({
    scope: normalizedScope,
    items: confirmedItems,
    supplierKey: normalizedSupplierKey,
    label: 'confirmed item',
  });

  const statements = [
    ...scopedConfirmed.map((item) =>
      statementLine({
        assertionClass: ASSERTION_CLASS.CONFIRMED_FACT_OUR_RECORDS,
        text:
          optionalText(item.description) ||
          optionalText(item.lineKind) ||
          'LEDGER_ITEM',
        amount: item.amount || null,
        reference:
          optionalText(item.reference) ||
          optionalText(item.normalizedReference),
        documentDate: optionalText(item.documentDate),
        evidenceReferences: item.evidence
          ? safeArray(Array.isArray(item.evidence) ? item.evidence : [item.evidence])
          : [],
      }),
    ),
    ...exceptionStatements({
      exceptions: scopedExceptions,
      locale: normalizedLocale,
      t,
    }),
  ];

  const balanceLines = [];
  const currencies = [];

  if (rollForward) {
    const currency =
      optionalText(rollForward.currency) ||
      optionalText(rollForward.closingBalance?.currency);

    currencies.push(currency);

    if (rollForward.calculatedClosingBalance) {
      balanceLines.push(
        `${t('pack.balanceOurRecords')}: ${formatExactMoney(
          rollForward.calculatedClosingBalance,
          normalizedLocale,
        )}`,
      );
    }

    if (rollForward.closingBalance) {
      balanceLines.push(
        `${t('pack.balanceStatement')}: ${formatExactMoney(
          rollForward.closingBalance,
          normalizedLocale,
        )}`,
      );
    } else {
      balanceLines.push(t('pack.balanceNotAvailable'));
    }

    const stated = rollForward.closingBalance?.amountMinor;
    const calculated = rollForward.calculatedClosingBalance?.amountMinor;

    if (
      stated !== undefined &&
      stated !== null &&
      calculated !== undefined &&
      calculated !== null &&
      currency
    ) {
      const difference = BigInt(stated) - BigInt(calculated);

      balanceLines.push(
        `${t('pack.balanceDifference')}: ${formatExactMoney(
          {
            amountMinor: difference.toString(),
            currency,
            scale: rollForward.closingBalance?.scale,
          },
          normalizedLocale,
        )}`,
      );
    }
  } else {
    balanceLines.push(t('pack.balanceNotAvailable'));
  }

  if (coverageSummary) {
    balanceLines.push(
      t('pack.coverageNotice', { coverage: String(coverageSummary) }),
    );
  }

  for (const statement of statements) {
    if (statement.amount?.currency) {
      currencies.push(statement.amount.currency);
    }
  }

  const subject = t('pack.subject', {
    supplier: supplierName || normalizedSupplierKey,
    period: periodLabel || '',
  }).trim();
  const header = [
    `${t('doc.supplierAccount')}: ${supplierName || normalizedSupplierKey}`,
    `${t('doc.period')}: ${periodLabel || '—'}`,
    `${t('doc.preparedOn')}: ${normalizedPreparedAt.slice(0, 10)}`,
  ];
  const bodyText = renderSupplierDocument({
    t,
    locale: normalizedLocale,
    subject,
    header,
    intro: note ? `${t('pack.intro')}\n\n${note}` : t('pack.intro'),
    statements,
    askLine: t('clarification.ask'),
    extraSections: [
      { heading: t('pack.balanceOurRecords'), lines: balanceLines },
    ],
    notices: [
      t('doc.draftNotice'),
      t('doc.noLegalClaimNotice'),
      t('doc.integrityNotice'),
    ],
  });

  return baseDraft({
    scope: normalizedScope,
    kind: COMMUNICATION_KIND.SUPPLIER_RECONCILIATION_PACK,
    locale: normalizedLocale,
    subject,
    bodyText,
    statements,
    supplierKey: normalizedSupplierKey,
    supplierName,
    currencies,
    preparedAt: normalizedPreparedAt,
    preparedByPrincipalId: principalId,
    relatedIds: {
      rollForwardId: rollForward?.rollForwardId || null,
      exceptionIds: Object.freeze(
        scopedExceptions.map((exception) => exception.exceptionId).sort(),
      ),
    },
    limitations: [
      'Draft only. No communication is sent by this module.',
      'Balances and lines are taken from our own records; the supplier has not agreed them.',
      'Unresolved differences are not asserted as amounts owed in either direction.',
    ],
  });
}

export function buildStatementClarificationRequestDraft({
  scope,
  locale = 'en',
  supplierKey,
  supplierName = null,
  periodLabel = null,
  unmatchedStatementLines = [],
  preparedAt,
  actor,
  contextNote = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedLocale = normalizeCommunicationLocale(locale);
  const t = translator(normalizedLocale);
  const normalizedSupplierKey = requiredText(
    supplierKey,
    'ERR_COMMUNICATION_SUPPLIER_KEY_REQUIRED',
  );
  const normalizedPreparedAt = normalizeIsoInstant(
    preparedAt,
    'ERR_COMMUNICATION_PREPARED_AT_REQUIRED_OR_INVALID',
  );
  const principalId = requiredText(
    actor?.principalId,
    'ERR_COMMUNICATION_ACTOR_REQUIRED',
  );
  const note = assertNoUnsupportedClaims(contextNote, 'contextNote');
  const lines = supplierScopedItems({
    scope: normalizedScope,
    items: unmatchedStatementLines,
    supplierKey: normalizedSupplierKey,
    label: 'statement line',
  });

  if (lines.length === 0) {
    fail('ERR_COMMUNICATION_NO_STATEMENT_LINES_TO_CLARIFY');
  }

  const statements = lines.map((line) =>
    statementLine({
      assertionClass: ASSERTION_CLASS.REQUESTED_CLARIFICATION,
      text:
        optionalText(line.description) ||
        optionalText(line.lineKind) ||
        'STATEMENT_LINE',
      amount: line.amount || null,
      reference:
        optionalText(line.reference) || optionalText(line.normalizedReference),
      documentDate: optionalText(line.documentDate),
      evidenceReferences: line.evidence
        ? safeArray(Array.isArray(line.evidence) ? line.evidence : [line.evidence])
        : [],
    }),
  );

  const subject = t('clarification.subject', {
    supplier: supplierName || normalizedSupplierKey,
    period: periodLabel || '',
  }).trim();
  const bodyText = renderSupplierDocument({
    t,
    locale: normalizedLocale,
    subject,
    header: [
      `${t('doc.supplierAccount')}: ${supplierName || normalizedSupplierKey}`,
      `${t('doc.period')}: ${periodLabel || '—'}`,
      `${t('doc.preparedOn')}: ${normalizedPreparedAt.slice(0, 10)}`,
    ],
    intro: note
      ? `${t('clarification.intro')}\n\n${note}`
      : t('clarification.intro'),
    statements,
    askLine: t('clarification.ask'),
    notices: [
      t('doc.draftNotice'),
      t('doc.noLegalClaimNotice'),
      t('doc.integrityNotice'),
    ],
  });

  return baseDraft({
    scope: normalizedScope,
    kind: COMMUNICATION_KIND.STATEMENT_CLARIFICATION_REQUEST,
    locale: normalizedLocale,
    subject,
    bodyText,
    statements,
    supplierKey: normalizedSupplierKey,
    supplierName,
    currencies: statements.map((statement) => statement.amount?.currency),
    preparedAt: normalizedPreparedAt,
    preparedByPrincipalId: principalId,
    relatedIds: {
      statementLineIds: Object.freeze(
        lines.map((line) => optionalText(line.lineId)).filter(Boolean).sort(),
      ),
    },
    limitations: [
      'Draft only. No communication is sent by this module.',
      'Lines are listed as questions, not as rejected or disputed items.',
    ],
  });
}

function inquiryDraft({
  scope,
  kind,
  locale,
  supplierKey,
  supplierName,
  opportunity,
  preparedAt,
  actor,
  contextNote,
  subjectKey,
  introKey,
  askKey,
  limitations,
}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedLocale = normalizeCommunicationLocale(locale);
  const t = translator(normalizedLocale);
  const normalizedPreparedAt = normalizeIsoInstant(
    preparedAt,
    'ERR_COMMUNICATION_PREPARED_AT_REQUIRED_OR_INVALID',
  );
  const principalId = requiredText(
    actor?.principalId,
    'ERR_COMMUNICATION_ACTOR_REQUIRED',
  );
  const note = assertNoUnsupportedClaims(contextNote, 'contextNote');

  if (!opportunity?.opportunityId) {
    fail('ERR_COMMUNICATION_OPPORTUNITY_REQUIRED');
  }

  if (opportunity.scope) {
    assertScopeIsolation(
      normalizedScope,
      opportunity.scope,
      `opportunity ${opportunity.opportunityId}`,
    );
  }

  const evidence = safeArray(opportunity.evidence);

  if (evidence.length === 0) {
    fail(
      'ERR_COMMUNICATION_OPPORTUNITY_EVIDENCE_REQUIRED',
      opportunity.opportunityId,
    );
  }

  const statements = [
    statementLine({
      assertionClass: ASSERTION_CLASS.CONFIRMED_FACT_OUR_RECORDS,
      text: String(opportunity.type || 'RECOVERY_ITEM'),
      amount: opportunity.amount || null,
      reference: optionalText(opportunity.reference),
      documentDate: optionalText(opportunity.documentDate),
      evidenceReferences: evidence,
    }),
    statementLine({
      assertionClass: ASSERTION_CLASS.UNRESOLVED_DISCREPANCY,
      text: String(
        optionalText(opportunity.description) ||
          `${opportunity.type} (${opportunity.valueState})`,
      ),
      amount: opportunity.amount || null,
      reference: optionalText(opportunity.reference),
      evidenceReferences: evidence,
    }),
    statementLine({
      assertionClass: ASSERTION_CLASS.REQUESTED_CLARIFICATION,
      text: t(askKey),
      evidenceReferences: [],
    }),
  ];

  const reference =
    optionalText(opportunity.reference) || opportunity.opportunityId;
  const subject = t(subjectKey, {
    supplier: supplierName || supplierKey || '',
    reference,
  }).trim();
  const bodyText = renderSupplierDocument({
    t,
    locale: normalizedLocale,
    subject,
    header: [
      `${t('doc.supplierAccount')}: ${supplierName || supplierKey || '—'}`,
      `${t('doc.ourReference')}: ${reference}`,
      `${t('doc.preparedOn')}: ${normalizedPreparedAt.slice(0, 10)}`,
    ],
    intro: note ? `${t(introKey)}\n\n${note}` : t(introKey),
    statements,
    askLine: t(askKey),
    notices: [
      t('doc.draftNotice'),
      t('doc.noLegalClaimNotice'),
      t('doc.integrityNotice'),
    ],
  });

  return baseDraft({
    scope: normalizedScope,
    kind,
    locale: normalizedLocale,
    subject,
    bodyText,
    statements,
    supplierKey: supplierKey || opportunity.supplierKey,
    supplierName,
    currencies: [opportunity.amount?.currency],
    preparedAt: normalizedPreparedAt,
    preparedByPrincipalId: principalId,
    relatedIds: {
      opportunityId: opportunity.opportunityId,
      economicKey: optionalText(opportunity.economicKey),
    },
    limitations,
  });
}

export function buildCreditNoteInquiryDraft({
  scope,
  locale = 'en',
  supplierKey = null,
  supplierName = null,
  opportunity,
  preparedAt,
  actor,
  contextNote = null,
} = {}) {
  return inquiryDraft({
    scope,
    kind: COMMUNICATION_KIND.CREDIT_NOTE_INQUIRY,
    locale,
    supplierKey: supplierKey || opportunity?.supplierKey,
    supplierName,
    opportunity,
    preparedAt,
    actor,
    contextNote,
    subjectKey: 'credit.subject',
    introKey: 'credit.intro',
    askKey: 'credit.ask',
    limitations: [
      'Draft only. No communication is sent by this module.',
      'A credit referenced here is not represented as issued, accepted or applied by the supplier.',
    ],
  });
}

export function buildOverpaymentInquiryDraft({
  scope,
  locale = 'en',
  supplierKey = null,
  supplierName = null,
  opportunity,
  preparedAt,
  actor,
  contextNote = null,
} = {}) {
  return inquiryDraft({
    scope,
    kind: COMMUNICATION_KIND.OVERPAYMENT_INQUIRY,
    locale,
    supplierKey: supplierKey || opportunity?.supplierKey,
    supplierName,
    opportunity,
    preparedAt,
    actor,
    contextNote,
    subjectKey: 'overpayment.subject',
    introKey: 'overpayment.intro',
    askKey: 'overpayment.ask',
    limitations: [
      'Draft only. No communication is sent by this module.',
      'A payment reference is not proof of bank settlement unless bank evidence is linked.',
      'No refund, offset or withholding is asserted or executed.',
    ],
  });
}

// Formal claim letter. Built strictly from verified source records:
// - the opportunity must carry evidence,
// - each claim line must reference at least one source record,
// - commercial terms may only be cited when a terms evidence reference is given,
// - free text is scanned for unsupported legal claims and rejected if found.
export function buildClaimLetterDraft({
  scope,
  locale = 'en',
  supplierKey = null,
  supplierName = null,
  opportunity,
  supportingRecords = [],
  contractualBasis = null,
  preparedAt,
  actor,
  contextNote = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedLocale = normalizeCommunicationLocale(locale);
  const t = translator(normalizedLocale);
  const normalizedPreparedAt = normalizeIsoInstant(
    preparedAt,
    'ERR_COMMUNICATION_PREPARED_AT_REQUIRED_OR_INVALID',
  );
  const principalId = requiredText(
    actor?.principalId,
    'ERR_COMMUNICATION_ACTOR_REQUIRED',
  );
  const note = assertNoUnsupportedClaims(contextNote, 'contextNote');

  if (!opportunity?.opportunityId) {
    fail('ERR_COMMUNICATION_OPPORTUNITY_REQUIRED');
  }

  if (opportunity.scope) {
    assertScopeIsolation(
      normalizedScope,
      opportunity.scope,
      `opportunity ${opportunity.opportunityId}`,
    );
  }

  const allowedValueStates = new Set([
    'EVIDENCE_SUPPORTED_RECOVERABLE',
    'FORMALLY_DISPUTED_OR_REQUESTED',
  ]);

  if (!allowedValueStates.has(String(opportunity.valueState))) {
    fail(
      'ERR_COMMUNICATION_CLAIM_REQUIRES_EVIDENCE_SUPPORTED_STATE',
      String(opportunity.valueState),
    );
  }

  const records = supplierScopedItems({
    scope: normalizedScope,
    items: supportingRecords,
    supplierKey: supplierKey || opportunity.supplierKey,
    label: 'supporting record',
  });
  const opportunityEvidence = safeArray(opportunity.evidence);

  if (opportunityEvidence.length === 0 && records.length === 0) {
    fail('ERR_COMMUNICATION_CLAIM_REQUIRES_SOURCE_RECORDS');
  }

  let basisLines = [];

  if (contractualBasis) {
    const termsText = assertNoUnsupportedClaims(
      contractualBasis.termsDescription,
      'contractualBasis.termsDescription',
    );
    const termsEvidence = normalizeEvidenceReference(
      contractualBasis.termsEvidenceReference,
    );

    if (!termsText || !termsEvidence) {
      fail('ERR_COMMUNICATION_CONTRACTUAL_BASIS_REQUIRES_VERIFIED_EVIDENCE');
    }

    basisLines.push(
      t('claim.basisTermsReference', {
        terms: termsText,
        termsEvidence:
          termsEvidence.filename ||
          termsEvidence.sourceId ||
          termsEvidence.evidenceId ||
          '',
      }),
    );
  } else {
    basisLines.push(t('claim.noTermsNotice'));
  }

  basisLines = [
    t('claim.basisFromRecords', {
      records:
        records.length > 0
          ? records
              .map(
                (record) =>
                  optionalText(record.reference) ||
                  optionalText(record.normalizedReference) ||
                  optionalText(record.lineId) ||
                  '',
              )
              .filter(Boolean)
              .join(', ')
          : opportunityEvidence
              .map(
                (reference) =>
                  optionalText(reference.filename) ||
                  optionalText(reference.sourceId) ||
                  '',
              )
              .filter(Boolean)
              .join(', '),
    }),
    ...basisLines,
  ];

  const statements = [
    statementLine({
      assertionClass: ASSERTION_CLASS.CONFIRMED_FACT_OUR_RECORDS,
      text: String(opportunity.type || 'RECOVERY_ITEM'),
      amount: opportunity.amount || null,
      reference: optionalText(opportunity.reference),
      documentDate: optionalText(opportunity.documentDate),
      evidenceReferences:
        opportunityEvidence.length > 0
          ? opportunityEvidence
          : records.flatMap((record) =>
              safeArray(
                Array.isArray(record.evidence)
                  ? record.evidence
                  : [record.evidence],
              ),
            ),
    }),
    ...records.map((record) =>
      statementLine({
        assertionClass: ASSERTION_CLASS.CONFIRMED_FACT_OUR_RECORDS,
        text:
          optionalText(record.description) ||
          optionalText(record.lineKind) ||
          'SOURCE_RECORD',
        amount: record.amount || null,
        reference:
          optionalText(record.reference) ||
          optionalText(record.normalizedReference),
        documentDate: optionalText(record.documentDate),
        evidenceReferences: safeArray(
          Array.isArray(record.evidence) ? record.evidence : [record.evidence],
        ),
      }),
    ),
    statementLine({
      assertionClass: ASSERTION_CLASS.REQUESTED_CLARIFICATION,
      text: t('claim.ask'),
      amount: opportunity.amount || null,
      evidenceReferences: [],
    }),
  ];

  const reference =
    optionalText(opportunity.reference) || opportunity.opportunityId;
  const subject = t('claim.subject', {
    supplier: supplierName || supplierKey || opportunity.supplierKey || '',
    reference,
  }).trim();
  const bodyText = renderSupplierDocument({
    t,
    locale: normalizedLocale,
    subject,
    header: [
      `${t('doc.supplierAccount')}: ${
        supplierName || supplierKey || opportunity.supplierKey || '—'
      }`,
      `${t('doc.ourReference')}: ${reference}`,
      `${t('doc.preparedOn')}: ${normalizedPreparedAt.slice(0, 10)}`,
    ],
    intro: note ? `${t('claim.intro')}\n\n${note}` : t('claim.intro'),
    statements,
    askLine: t('claim.ask'),
    extraSections: [{ heading: t('claim.basisHeading'), lines: basisLines }],
    notices: [
      t('doc.draftNotice'),
      t('claim.statusNotice'),
      t('doc.noLegalClaimNotice'),
      t('doc.integrityNotice'),
    ],
  });

  return baseDraft({
    scope: normalizedScope,
    kind: COMMUNICATION_KIND.FORMAL_CLAIM_LETTER,
    locale: normalizedLocale,
    subject,
    bodyText,
    statements,
    supplierKey: supplierKey || opportunity.supplierKey,
    supplierName,
    currencies: [opportunity.amount?.currency],
    preparedAt: normalizedPreparedAt,
    preparedByPrincipalId: principalId,
    relatedIds: {
      opportunityId: opportunity.opportunityId,
      economicKey: optionalText(opportunity.economicKey),
      supportingRecordIds: Object.freeze(
        records.map((record) => optionalText(record.lineId)).filter(Boolean).sort(),
      ),
    },
    limitations: [
      'Draft only. No communication is sent by this module.',
      'The request is based on our source records; it makes no legal determination.',
      'Nothing here records supplier acceptance, cash recovery or prevented payment.',
      contractualBasis
        ? 'Commercial terms are cited only with a supplied terms evidence reference.'
        : 'No verified contractual terms were supplied, so none are cited.',
    ],
  });
}

export function buildContinuousControlDigest({
  scope,
  locale = 'en',
  run,
  recurrence = null,
  actionDrafts = [],
  preparedAt,
  actor,
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedLocale = normalizeCommunicationLocale(locale);
  const t = translator(normalizedLocale);
  const normalizedPreparedAt = normalizeIsoInstant(
    preparedAt,
    'ERR_COMMUNICATION_PREPARED_AT_REQUIRED_OR_INVALID',
  );
  const principalId = requiredText(
    actor?.principalId,
    'ERR_COMMUNICATION_ACTOR_REQUIRED',
  );

  if (!run?.controlRunId) {
    fail('ERR_COMMUNICATION_CONTROL_RUN_REQUIRED');
  }

  assertScopeIsolation(
    normalizedScope,
    run.scope,
    `control run ${run.controlRunId}`,
  );

  if (recurrence) {
    assertScopeIsolation(
      normalizedScope,
      recurrence.scope,
      `recurrence summary ${recurrence.recurringSummaryId}`,
    );
  }

  const byState = (state) =>
    safeArray(run.results).filter(
      (result) => result.findingState === state,
    );

  const findingLine = (result) =>
    `  • ${t('digest.findingLine', {
      severity: result.finding.severity,
      domain: result.finding.domain,
      description: result.finding.description,
    })}${
      result.finding.amount
        ? ` — ${formatExactMoney(result.finding.amount, normalizedLocale)}`
        : ''
    }`;

  const section = (headingKey, results) => [
    t(headingKey),
    ...(results.length > 0
      ? results.map(findingLine)
      : [`  ${t('doc.none')}`]),
  ];

  const recurringLines = safeArray(recurrence?.recurringControls).map(
    (entry) =>
      `  • ${t('digest.recurringLine', {
        domain: entry.domain,
        supplier: entry.supplierKey || '—',
        count: entry.runCount,
        first: String(entry.firstSeenAt).slice(0, 10),
        last: String(entry.lastSeenAt).slice(0, 10),
      })}`,
  );
  const actionLines = safeArray(actionDrafts).map(
    (draft) =>
      `  • ${t('digest.actionLine', {
        title: draft.title,
        action: draft.nextAction,
      })}`,
  );

  const bodyText = [
    t('digest.title'),
    '',
    `${t('digest.runHeading')}: ${run.controlRunId}`,
    `${t('doc.preparedOn')}: ${normalizedPreparedAt.slice(0, 10)}`,
    `${t('digest.mode')}: ${run.monitoringMode}`,
    `${t('digest.trigger')}: ${run.trigger}`,
    '',
    ...section('digest.newHeading', byState('NEW')),
    '',
    ...section('digest.changedHeading', [
      ...byState('CHANGED'),
      ...byState('IMPROVED'),
    ]),
    '',
    ...section('digest.persistingHeading', byState('PERSISTING')),
    '',
    ...section('digest.clearedHeading', byState('CLEARED')),
    '',
    t('digest.recurringHeading'),
    ...(recurringLines.length > 0
      ? recurringLines
      : [`  ${t('doc.none')}`]),
    '',
    t('digest.actionsHeading'),
    ...(actionLines.length > 0 ? actionLines : [`  ${t('doc.none')}`]),
    '',
    t('digest.internalNotice'),
    t('digest.noRealTime'),
    t('doc.integrityNotice'),
  ].join('\n');

  const statements = safeArray(run.results).map((result) =>
    statementLine({
      assertionClass:
        result.findingState === 'CLEARED'
          ? ASSERTION_CLASS.CONFIRMED_FACT_OUR_RECORDS
          : ASSERTION_CLASS.UNRESOLVED_DISCREPANCY,
      text: `${result.finding.domain}: ${result.finding.description}`,
      amount: result.finding.amount || null,
      reference: result.finding.signature,
      evidenceReferences:
        result.findingState === 'CLEARED'
          ? result.finding.evidenceReferences.length > 0
            ? result.finding.evidenceReferences
            : [{ sourceId: run.sessionId }]
          : result.finding.evidenceReferences,
    }),
  );

  return baseDraft({
    scope: normalizedScope,
    kind: COMMUNICATION_KIND.CONTINUOUS_CONTROL_DIGEST,
    locale: normalizedLocale,
    subject: `${t('digest.title')} — ${String(run.occurredAt).slice(0, 10)}`,
    bodyText,
    statements,
    supplierKey: null,
    supplierName: null,
    currencies: statements.map((statement) => statement.amount?.currency),
    preparedAt: normalizedPreparedAt,
    preparedByPrincipalId: principalId,
    relatedIds: {
      controlRunId: run.controlRunId,
      sessionId: run.sessionId,
      recurringSummaryId: recurrence?.recurringSummaryId || null,
    },
    limitations: [
      'Internal document for this client scope only; it must not be sent to a supplier.',
      run.monitoringMode === 'EVENT_DRIVEN_REAL_SOURCE'
        ? 'An event source is connected; runs may be triggered by arriving data.'
        : 'Run on demand. No real-time monitoring is claimed.',
    ],
    direction: COMMUNICATION_DIRECTION.INTERNAL_DOCUMENT,
  });
}

// Chooses the appropriate supplier-facing draft for a recovery opportunity and
// returns it. Unknown types fall back to a clarification-style inquiry built on
// the overpayment template only when payment evidence exists; otherwise the
// credit template is used, since it makes the weakest assertion.
export function buildSupplierCommunicationForOpportunity({
  scope,
  locale = 'en',
  opportunity,
  supplierName = null,
  preparedAt,
  actor,
  contextNote = null,
  preferClaimLetter = false,
  supportingRecords = [],
  contractualBasis = null,
} = {}) {
  if (!opportunity?.opportunityId) {
    fail('ERR_COMMUNICATION_OPPORTUNITY_REQUIRED');
  }

  const type = String(opportunity.type || '').toUpperCase();

  if (preferClaimLetter) {
    return buildClaimLetterDraft({
      scope,
      locale,
      supplierName,
      opportunity,
      supportingRecords,
      contractualBasis,
      preparedAt,
      actor,
      contextNote,
    });
  }

  if (type.includes('CREDIT')) {
    return buildCreditNoteInquiryDraft({
      scope,
      locale,
      supplierName,
      opportunity,
      preparedAt,
      actor,
      contextNote,
    });
  }

  if (type.includes('PAYMENT')) {
    return buildOverpaymentInquiryDraft({
      scope,
      locale,
      supplierName,
      opportunity,
      preparedAt,
      actor,
      contextNote,
    });
  }

  return buildCreditNoteInquiryDraft({
    scope,
    locale,
    supplierName,
    opportunity,
    preparedAt,
    actor,
    contextNote,
  });
}

export function buildCommunicationExportFile(draft) {
  if (!draft?.communicationDraftId) {
    fail('ERR_COMMUNICATION_DRAFT_REQUIRED');
  }

  return Object.freeze({
    filename: `${draft.kind.toLowerCase()}-${draft.communicationDraftId}.txt`,
    format: 'TEXT',
    locale: draft.locale,
    textDirection: draft.textDirection,
    content: draft.bodyText,
    generatedLocally: true,
    transmitted: false,
  });
}
