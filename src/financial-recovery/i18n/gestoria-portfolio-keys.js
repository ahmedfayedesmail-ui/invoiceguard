// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// EN / ES / AR localization keys for the Gestoría Portfolio panel.

export const GESTORIA_PORTFOLIO_LOCALES = Object.freeze([
  'en',
  'es',
  'ar',
]);

const RTL = new Set(['ar']);

export function normalizePortfolioLocale(locale) {
  const base = String(locale || 'en')
    .trim()
    .toLowerCase()
    .replace('_', '-')
    .split('-')[0];

  return GESTORIA_PORTFOLIO_LOCALES.includes(base) ? base : 'en';
}

export function isRtlPortfolioLocale(locale) {
  return RTL.has(normalizePortfolioLocale(locale));
}

const EN = Object.freeze({
  'portfolio.title': 'Firm portfolio',
  'portfolio.firmLine': 'Firm tenant {tenant}',
  'portfolio.asOf': 'As of {date}',
  'portfolio.preparedBy': 'Prepared by {principal}',
  'portfolio.refresh': 'Refresh',
  'portfolio.scopeErrorTitle': 'Portfolio scope was blocked',
  'portfolio.tab.overview': 'Overview',
  'portfolio.tab.clients': 'Clients',
  'portfolio.tab.workload': 'Workload',
  'portfolio.tab.signOff': 'Period sign-off',
  'portfolio.tab.trend': 'Trend',
  'portfolio.tab.export': 'Export',
  'portfolio.kpi.clients': 'Clients',
  'portfolio.kpi.authorized': 'Authorized',
  'portfolio.kpi.unauthorized': 'Unauthorized',
  'portfolio.kpi.workItems': 'Work items',
  'portfolio.kpi.openCases': 'Open cases',
  'portfolio.kpi.openFindings': 'Open control findings',
  'portfolio.kpi.highSeverity': 'High-severity open',
  'portfolio.kpi.pendingDrafts': 'Pending drafts',
  'portfolio.kpi.coverage': 'Avg claim-ready coverage',
  'portfolio.values.heading':
    'Potential and verified values by category and currency',
  'portfolio.values.category.POTENTIAL_EXPOSURE': 'Potential exposure',
  'portfolio.values.category.EVIDENCE_SUPPORTED_RECOVERABLE':
    'Evidence-supported recoverable',
  'portfolio.values.category.FORMALLY_REQUESTED': 'Formally requested',
  'portfolio.values.category.SUPPLIER_ACCEPTED_CREDIT':
    'Supplier accepted credit',
  'portfolio.values.category.CASH_RECOVERED_BANK_SUPPORTED':
    'Cash recovered (bank supported)',
  'portfolio.values.category.VERIFIED_PAYMENT_PREVENTED':
    'Verified payment prevented',
  'portfolio.values.category.SIMULATED_SCENARIO': 'Simulated scenario',
  'portfolio.values.notice':
    'Value categories are reported separately and are never combined into a single total. No currency conversion is performed.',
  'portfolio.status.UNAUTHORIZED': 'Unauthorized',
  'portfolio.status.NO_SESSION': 'No session',
  'portfolio.status.IN_PROGRESS': 'In progress',
  'portfolio.status.REVIEW_PENDING': 'Review pending',
  'portfolio.status.SIGNED_OFF': 'Signed off',
  'portfolio.status.REOPENED': 'Reopened',
  'portfolio.status.STALE': 'Stale',
  'portfolio.urgency.URGENT_LAPSED': 'Deadline lapsed',
  'portfolio.urgency.URGENT_NOW': 'Urgent',
  'portfolio.urgency.APPROACHING': 'Approaching',
  'portfolio.urgency.COMFORTABLE': 'In time',
  'portfolio.urgency.UNKNOWN': 'Unknown',
  'portfolio.clients.caption':
    'Per-client workload and coverage. Unauthorized clients are counted but disclose no details.',
  'portfolio.col.client': 'Client',
  'portfolio.col.status': 'Status',
  'portfolio.col.urgency': 'Urgency',
  'portfolio.col.coverage': 'Coverage',
  'portfolio.col.workItems': 'Work items',
  'portfolio.col.cases': 'Cases',
  'portfolio.col.findings': 'Findings',
  'portfolio.col.drafts': 'Drafts',
  'portfolio.col.lastActivity': 'Last activity',
  'portfolio.col.signOff': 'Period sign-off',
  'portfolio.workload.caption':
    'Top authorized clients ranked by urgency and workload score.',
  'portfolio.workload.doFirst': 'Do first',
  'portfolio.workload.score': 'Workload score',
  'portfolio.workload.notice':
    'The workload score orders firm attention; it is not a probability of recovery or a client risk score.',
  'portfolio.signOff.caption':
    'Period sign-off status for authorized clients.',
  'portfolio.signOff.signedAt': 'Signed at',
  'portfolio.signOff.signedBy': 'Signed by',
  'portfolio.signOff.reopenedAt': 'Reopened at',
  'portfolio.signOff.overdue': 'Overdue',
  'portfolio.signOff.notOverdue': 'Not overdue',
  'portfolio.signOff.notice':
    'This panel does not sign off on behalf of any client. It reports what was already recorded against each client workspace.',
  'portfolio.trend.heading': 'Portfolio trend',
  'portfolio.trend.window': 'Window {start} → {end} ({count} snapshots)',
  'portfolio.trend.date': 'Snapshot date',
  'portfolio.trend.change.workItems': 'Work items change',
  'portfolio.trend.change.cases': 'Open cases change',
  'portfolio.trend.change.findings': 'Open findings change',
  'portfolio.trend.change.highSeverity': 'High-severity change',
  'portfolio.trend.change.coverage': 'Coverage change (pp)',
  'portfolio.trend.notice':
    'Trends are built from aggregates only. No cross-client source data is compared.',
  'portfolio.export.heading': 'Portfolio export',
  'portfolio.export.formatJson': 'Download JSON',
  'portfolio.export.formatText': 'Download text',
  'portfolio.export.notice':
    'Exports contain aggregates and client identifiers only. No supplier records, invoice numbers or evidence hashes are included.',
  'portfolio.empty.clients': 'No clients in this portfolio snapshot.',
  'portfolio.empty.workload': 'No workload rows to display.',
  'portfolio.empty.signOff': 'No sign-off rows to display.',
  'portfolio.empty.trend':
    'No portfolio history available for trend analysis yet.',
  'portfolio.scopeIsolation':
    'Each client workspace stays isolated. This view aggregates counts and currency-separated totals only.',
  'portfolio.unauthorizedHidden':
    '{count} client(s) are not authorized for this principal and are not disclosed here.',
});

const ES = Object.freeze({
  'portfolio.title': 'Cartera de la asesoría',
  'portfolio.firmLine': 'Tenant de la firma {tenant}',
  'portfolio.asOf': 'A fecha de {date}',
  'portfolio.preparedBy': 'Preparado por {principal}',
  'portfolio.refresh': 'Actualizar',
  'portfolio.scopeErrorTitle': 'Se ha bloqueado el ámbito de cartera',
  'portfolio.tab.overview': 'Resumen',
  'portfolio.tab.clients': 'Clientes',
  'portfolio.tab.workload': 'Carga de trabajo',
  'portfolio.tab.signOff': 'Cierre de periodo',
  'portfolio.tab.trend': 'Tendencia',
  'portfolio.tab.export': 'Exportar',
  'portfolio.kpi.clients': 'Clientes',
  'portfolio.kpi.authorized': 'Autorizados',
  'portfolio.kpi.unauthorized': 'No autorizados',
  'portfolio.kpi.workItems': 'Partidas',
  'portfolio.kpi.openCases': 'Casos abiertos',
  'portfolio.kpi.openFindings': 'Hallazgos abiertos',
  'portfolio.kpi.highSeverity': 'Alta severidad abierta',
  'portfolio.kpi.pendingDrafts': 'Borradores pendientes',
  'portfolio.kpi.coverage': 'Cobertura media lista para reclamar',
  'portfolio.values.heading':
    'Valores potenciales y verificados por categoría y divisa',
  'portfolio.values.category.POTENTIAL_EXPOSURE': 'Exposición potencial',
  'portfolio.values.category.EVIDENCE_SUPPORTED_RECOVERABLE':
    'Recuperable con evidencia',
  'portfolio.values.category.FORMALLY_REQUESTED': 'Solicitado formalmente',
  'portfolio.values.category.SUPPLIER_ACCEPTED_CREDIT':
    'Abono aceptado por proveedor',
  'portfolio.values.category.CASH_RECOVERED_BANK_SUPPORTED':
    'Efectivo recuperado (con evidencia bancaria)',
  'portfolio.values.category.VERIFIED_PAYMENT_PREVENTED':
    'Pago evitado verificado',
  'portfolio.values.category.SIMULATED_SCENARIO': 'Escenario simulado',
  'portfolio.values.notice':
    'Las categorías de valor se informan por separado y nunca se combinan en un único total. No se realiza conversión de divisas.',
  'portfolio.status.UNAUTHORIZED': 'No autorizado',
  'portfolio.status.NO_SESSION': 'Sin sesión',
  'portfolio.status.IN_PROGRESS': 'En curso',
  'portfolio.status.REVIEW_PENDING': 'Pendiente de revisión',
  'portfolio.status.SIGNED_OFF': 'Firmado',
  'portfolio.status.REOPENED': 'Reabierto',
  'portfolio.status.STALE': 'Sin actividad',
  'portfolio.urgency.URGENT_LAPSED': 'Plazo vencido',
  'portfolio.urgency.URGENT_NOW': 'Urgente',
  'portfolio.urgency.APPROACHING': 'Se aproxima',
  'portfolio.urgency.COMFORTABLE': 'En plazo',
  'portfolio.urgency.UNKNOWN': 'Desconocido',
  'portfolio.clients.caption':
    'Carga y cobertura por cliente. Los clientes no autorizados se cuentan pero no se muestran detalles.',
  'portfolio.col.client': 'Cliente',
  'portfolio.col.status': 'Estado',
  'portfolio.col.urgency': 'Urgencia',
  'portfolio.col.coverage': 'Cobertura',
  'portfolio.col.workItems': 'Partidas',
  'portfolio.col.cases': 'Casos',
  'portfolio.col.findings': 'Hallazgos',
  'portfolio.col.drafts': 'Borradores',
  'portfolio.col.lastActivity': 'Última actividad',
  'portfolio.col.signOff': 'Cierre de periodo',
  'portfolio.workload.caption':
    'Principales clientes autorizados ordenados por urgencia y puntuación de carga.',
  'portfolio.workload.doFirst': 'Hacer primero',
  'portfolio.workload.score': 'Puntuación de carga',
  'portfolio.workload.notice':
    'La puntuación de carga ordena la atención de la firma; no es una probabilidad de recuperación ni una puntuación de riesgo del cliente.',
  'portfolio.signOff.caption':
    'Estado del cierre de periodo para los clientes autorizados.',
  'portfolio.signOff.signedAt': 'Firmado el',
  'portfolio.signOff.signedBy': 'Firmado por',
  'portfolio.signOff.reopenedAt': 'Reabierto el',
  'portfolio.signOff.overdue': 'Vencido',
  'portfolio.signOff.notOverdue': 'No vencido',
  'portfolio.signOff.notice':
    'Este panel no firma el cierre en nombre de ningún cliente. Solo refleja lo registrado en cada espacio de cliente.',
  'portfolio.trend.heading': 'Tendencia de la cartera',
  'portfolio.trend.window':
    'Ventana {start} → {end} ({count} instantáneas)',
  'portfolio.trend.date': 'Fecha de instantánea',
  'portfolio.trend.change.workItems': 'Cambio en partidas',
  'portfolio.trend.change.cases': 'Cambio en casos abiertos',
  'portfolio.trend.change.findings': 'Cambio en hallazgos abiertos',
  'portfolio.trend.change.highSeverity': 'Cambio en alta severidad',
  'portfolio.trend.change.coverage': 'Cambio de cobertura (pp)',
  'portfolio.trend.notice':
    'Las tendencias se basan solo en agregados. No se comparan datos de origen entre clientes.',
  'portfolio.export.heading': 'Exportación de cartera',
  'portfolio.export.formatJson': 'Descargar JSON',
  'portfolio.export.formatText': 'Descargar texto',
  'portfolio.export.notice':
    'Las exportaciones contienen solo agregados e identificadores de cliente. No se incluyen registros de proveedor, números de factura ni hashes de evidencia.',
  'portfolio.empty.clients': 'No hay clientes en esta instantánea de cartera.',
  'portfolio.empty.workload': 'No hay filas de carga para mostrar.',
  'portfolio.empty.signOff': 'No hay filas de cierre para mostrar.',
  'portfolio.empty.trend':
    'Aún no hay histórico de cartera para análisis de tendencia.',
  'portfolio.scopeIsolation':
    'Cada espacio de cliente se mantiene aislado. Esta vista agrega solo recuentos y totales por divisa.',
  'portfolio.unauthorizedHidden':
    'Hay {count} cliente(s) no autorizados para este usuario y no se muestran aquí.',
});

const AR = Object.freeze({
  'portfolio.title': 'محفظة المكتب',
  'portfolio.firmLine': 'مستأجر المكتب {tenant}',
  'portfolio.asOf': 'حتى تاريخ {date}',
  'portfolio.preparedBy': 'أُعد بواسطة {principal}',
  'portfolio.refresh': 'تحديث',
  'portfolio.scopeErrorTitle': 'تم حجب نطاق المحفظة',
  'portfolio.tab.overview': 'نظرة عامة',
  'portfolio.tab.clients': 'العملاء',
  'portfolio.tab.workload': 'عبء العمل',
  'portfolio.tab.signOff': 'إقفال الفترة',
  'portfolio.tab.trend': 'الاتجاه',
  'portfolio.tab.export': 'تصدير',
  'portfolio.kpi.clients': 'العملاء',
  'portfolio.kpi.authorized': 'مُفوَّض',
  'portfolio.kpi.unauthorized': 'غير مُفوَّض',
  'portfolio.kpi.workItems': 'البنود',
  'portfolio.kpi.openCases': 'حالات مفتوحة',
  'portfolio.kpi.openFindings': 'نتائج رقابية مفتوحة',
  'portfolio.kpi.highSeverity': 'خطورة عالية مفتوحة',
  'portfolio.kpi.pendingDrafts': 'مسودات معلّقة',
  'portfolio.kpi.coverage': 'متوسط الجاهزية للمطالبة',
  'portfolio.values.heading':
    'القيم المحتملة والمحققة حسب الفئة والعملة',
  'portfolio.values.category.POTENTIAL_EXPOSURE': 'تعرض محتمل',
  'portfolio.values.category.EVIDENCE_SUPPORTED_RECOVERABLE':
    'قابل للاسترداد بأدلة',
  'portfolio.values.category.FORMALLY_REQUESTED': 'مطلوب رسمياً',
  'portfolio.values.category.SUPPLIER_ACCEPTED_CREDIT':
    'إشعار دائن مقبول من المورد',
  'portfolio.values.category.CASH_RECOVERED_BANK_SUPPORTED':
    'نقد مسترد بأدلة بنكية',
  'portfolio.values.category.VERIFIED_PAYMENT_PREVENTED':
    'منع دفع موثّق',
  'portfolio.values.category.SIMULATED_SCENARIO': 'سيناريو محاكاة',
  'portfolio.values.notice':
    'تُعرض فئات القيم منفصلة ولا تُجمع أبداً في إجمالي واحد. ولا يُجرى تحويل عملات.',
  'portfolio.status.UNAUTHORIZED': 'غير مُفوَّض',
  'portfolio.status.NO_SESSION': 'لا توجد جلسة',
  'portfolio.status.IN_PROGRESS': 'قيد التنفيذ',
  'portfolio.status.REVIEW_PENDING': 'بانتظار المراجعة',
  'portfolio.status.SIGNED_OFF': 'مُقفل',
  'portfolio.status.REOPENED': 'أُعيد فتحه',
  'portfolio.status.STALE': 'بلا نشاط',
  'portfolio.urgency.URGENT_LAPSED': 'المهلة انقضت',
  'portfolio.urgency.URGENT_NOW': 'عاجل',
  'portfolio.urgency.APPROACHING': 'يقترب',
  'portfolio.urgency.COMFORTABLE': 'ضمن المهلة',
  'portfolio.urgency.UNKNOWN': 'غير معروف',
  'portfolio.clients.caption':
    'عبء العمل والتغطية لكل عميل. تُحسب الجهات غير المفوضة دون كشف أي تفاصيل.',
  'portfolio.col.client': 'العميل',
  'portfolio.col.status': 'الحالة',
  'portfolio.col.urgency': 'العجلة',
  'portfolio.col.coverage': 'التغطية',
  'portfolio.col.workItems': 'البنود',
  'portfolio.col.cases': 'الحالات',
  'portfolio.col.findings': 'النتائج',
  'portfolio.col.drafts': 'المسودات',
  'portfolio.col.lastActivity': 'آخر نشاط',
  'portfolio.col.signOff': 'إقفال الفترة',
  'portfolio.workload.caption':
    'أهم العملاء المفوضين مرتبين حسب العجلة ودرجة العبء.',
  'portfolio.workload.doFirst': 'ابدأ بها',
  'portfolio.workload.score': 'درجة العبء',
  'portfolio.workload.notice':
    'درجة العبء ترتب اهتمام المكتب فقط، وليست احتمال استرداد ولا درجة مخاطر للعميل.',
  'portfolio.signOff.caption': 'حالة إقفال الفترة للعملاء المفوضين.',
  'portfolio.signOff.signedAt': 'تاريخ الإقفال',
  'portfolio.signOff.signedBy': 'أُقفل بواسطة',
  'portfolio.signOff.reopenedAt': 'تاريخ إعادة الفتح',
  'portfolio.signOff.overdue': 'متأخر',
  'portfolio.signOff.notOverdue': 'غير متأخر',
  'portfolio.signOff.notice':
    'لا تُقفل هذه اللوحة باسم أي عميل. هي تعرض فقط ما سُجل مسبقاً في مساحة كل عميل.',
  'portfolio.trend.heading': 'اتجاه المحفظة',
  'portfolio.trend.window':
    'النافذة {start} ← {end} ({count} لقطات)',
  'portfolio.trend.date': 'تاريخ اللقطة',
  'portfolio.trend.change.workItems': 'تغير البنود',
  'portfolio.trend.change.cases': 'تغير الحالات المفتوحة',
  'portfolio.trend.change.findings': 'تغير النتائج المفتوحة',
  'portfolio.trend.change.highSeverity': 'تغير الخطورة العالية',
  'portfolio.trend.change.coverage': 'تغير التغطية بالنقاط',
  'portfolio.trend.notice':
    'الاتجاهات مبنية على المجاميع فقط ولا تُقارن أي بيانات مصدر بين العملاء.',
  'portfolio.export.heading': 'تصدير المحفظة',
  'portfolio.export.formatJson': 'تنزيل JSON',
  'portfolio.export.formatText': 'تنزيل نص',
  'portfolio.export.notice':
    'تحتوي عمليات التصدير على مجاميع ومعرفات عملاء فقط، ولا تتضمن سجلات موردين أو أرقام فواتير أو بصمات أدلة.',
  'portfolio.empty.clients': 'لا يوجد عملاء في لقطة المحفظة هذه.',
  'portfolio.empty.workload': 'لا توجد صفوف عبء لعرضها.',
  'portfolio.empty.signOff': 'لا توجد صفوف إقفال لعرضها.',
  'portfolio.empty.trend': 'لا يوجد سجل محفظة لتحليل الاتجاه بعد.',
  'portfolio.scopeIsolation':
    'تبقى مساحة كل عميل معزولة. يجمع هذا العرض فقط الأعداد والإجماليات حسب العملة.',
  'portfolio.unauthorizedHidden':
    '{count} من العملاء غير مفوضين لهذا المستخدم ولا يظهرون هنا.',
});

export const GESTORIA_PORTFOLIO_MESSAGES = Object.freeze({
  en: EN,
  es: ES,
  ar: AR,
});

export function translatePortfolio(locale, key, variables = {}) {
  const normalized = normalizePortfolioLocale(locale);
  const bundle = GESTORIA_PORTFOLIO_MESSAGES[normalized] || EN;
  const template = bundle[key] ?? EN[key] ?? key;

  return String(template).replace(
    /\{([A-Za-z0-9_]+)\}/g,
    (match, name) =>
      Object.prototype.hasOwnProperty.call(variables, name)
        ? String(variables[name])
        : '',
  );
}

export function mergeGestoriaPortfolioKeys(
  existingBundlesByLocale = {},
) {
  const merged = {};

  for (const locale of GESTORIA_PORTFOLIO_LOCALES) {
    merged[locale] = Object.freeze({
      ...GESTORIA_PORTFOLIO_MESSAGES[locale],
      ...(existingBundlesByLocale[locale] || {}),
    });
  }

  for (const [locale, bundle] of Object.entries(
    existingBundlesByLocale,
  )) {
    if (!merged[locale]) {
      merged[locale] = bundle;
    }
  }

  return Object.freeze(merged);
}

export function listMissingGestoriaPortfolioKeys(locale) {
  const normalized = normalizePortfolioLocale(locale);
  const bundle = GESTORIA_PORTFOLIO_MESSAGES[normalized] || {};

  return Object.freeze(
    Object.keys(EN).filter(
      (key) => !Object.prototype.hasOwnProperty.call(bundle, key),
    ),
  );
}
