// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// EN / ES / AR localization keys for the Recovery Workbench panel.
//
// These keys are kept in a dedicated bundle so the existing i18n files from the
// earlier batches are not rewritten. `mergeRecoveryWorkbenchKeys` lets the
// existing locale registry absorb them without duplication; until it does, the
// panel resolves keys directly from here, so no key is ever rendered raw.

export const RECOVERY_WORKBENCH_LOCALES = Object.freeze(['en', 'es', 'ar']);

const RTL = new Set(['ar']);

export function normalizeWorkbenchLocale(locale) {
  const base = String(locale || 'en')
    .trim()
    .toLowerCase()
    .replace('_', '-')
    .split('-')[0];

  return RECOVERY_WORKBENCH_LOCALES.includes(base) ? base : 'en';
}

export function isRtlWorkbenchLocale(locale) {
  return RTL.has(normalizeWorkbenchLocale(locale));
}

const EN = Object.freeze({
  'workbench.title': 'Recovery workbench',
  'workbench.scopeLine': 'Tenant {tenant} · client {client} · entity {entity}',
  'workbench.noScope': 'No scope selected.',
  'workbench.asOfLine': 'As of {date}',
  'workbench.languageGroup': 'Document language',
  'workbench.language.en': 'EN',
  'workbench.language.es': 'ES',
  'workbench.language.ar': 'AR',
  'workbench.refresh': 'Recalculate',
  'workbench.scopeErrorTitle': 'Data from another scope was blocked',
  'workbench.scopeErrorBody':
    'Records supplied to this panel did not all belong to the selected tenant, client and legal entity. No financial data is shown.',
  'workbench.draftOnlyTitle': 'Drafts only',
  'workbench.draftOnlyBody':
    'Supplier communications prepared here are local drafts. Nothing is sent, no ERP record is changed and no payment is executed.',
  'workbench.monitoringTitle': 'Monitoring mode',
  'workbench.monitoringOnDemand':
    'Controls run on demand when you recalculate or import new data. Real-time monitoring is not available because no event source is connected.',
  'workbench.monitoringEventDriven':
    'An event source is connected, so control runs can be triggered when new data arrives.',
  'workbench.integrationTitle': 'Platform integration status',
  'workbench.integrationRequiredPresent':
    'All required platform interfaces were supplied to this session.',
  'workbench.integrationRequiredMissing':
    '{count} required platform interface(s) were not supplied. Dependent features stay unavailable instead of guessing.',
  'workbench.integrationUnverified':
    'Interface shapes are declared by this module and have not been independently verified here.',
  'workbench.integrationAssumptions': 'Open integration assumptions ({count})',
  'workbench.tab.priorities': 'Priorities',
  'workbench.tab.evidence': 'Evidence readiness',
  'workbench.tab.communications': 'Communication drafts',
  'workbench.tab.controlDigest': 'Control digest',
  'workbench.empty.priorities':
    'No prioritized recovery items. Run a reconciliation session to populate this queue.',
  'workbench.empty.evidence': 'No evidence readiness assessments for this period.',
  'workbench.empty.communications':
    'No communication drafts yet. Prepare one from the priorities list.',
  'workbench.empty.draftSelection': 'Select a draft to preview it.',
  'workbench.empty.controlDigest': 'No control run has been performed for this scope yet.',
  'workbench.priorities.caption':
    'Recovery work ordered by evidence readiness, supplied deadline, amount within its own currency, supplier responsiveness and recurrence.',
  'workbench.evidence.caption':
    'Evidence required for each recovery item and what is still missing.',
  'workbench.digest.caption': 'Control findings in the latest run, with their change state.',
  'workbench.col.band': 'Priority',
  'workbench.col.type': 'Type',
  'workbench.col.supplier': 'Supplier',
  'workbench.col.amount': 'Amount',
  'workbench.col.readiness': 'Evidence',
  'workbench.col.deadline': 'Deadline',
  'workbench.col.score': 'Order',
  'workbench.col.nextStep': 'Next step',
  'workbench.col.actions': 'Actions',
  'workbench.col.requirements': 'Met',
  'workbench.col.missing': 'Missing',
  'workbench.col.state': 'State',
  'workbench.col.severity': 'Severity',
  'workbench.col.domain': 'Control',
  'workbench.col.description': 'Finding',
  'workbench.col.review': 'Review',
  'workbench.band.DO_FIRST': 'Do first',
  'workbench.band.DO_NEXT': 'Do next',
  'workbench.band.EVIDENCE_FIRST': 'Evidence first',
  'workbench.band.WATCH': 'Watch',
  'workbench.readiness.CLAIM_READY': 'Claim ready',
  'workbench.readiness.NEARLY_READY': 'Nearly ready',
  'workbench.readiness.NEEDS_EVIDENCE': 'Needs evidence',
  'workbench.readiness.INSUFFICIENT': 'Insufficient',
  'workbench.deadline.UNKNOWN': 'Deadline unknown',
  'workbench.deadline.COMFORTABLE': 'In time',
  'workbench.deadline.APPROACHING': 'Approaching',
  'workbench.deadline.URGENT': 'Urgent',
  'workbench.deadline.LAPSED': 'Lapsed',
  'workbench.deadlineDays': '{state} · {days} days',
  'workbench.requirement.SOURCE_DOCUMENT': 'Source document',
  'workbench.requirement.INTEGRITY_HASH': 'Integrity hash',
  'workbench.requirement.SUPPLIER_STATEMENT_LINE': 'Statement line',
  'workbench.requirement.PAYMENT_RECORD': 'Payment record',
  'workbench.requirement.BANK_SUPPORT': 'Bank evidence',
  'workbench.requirement.PO_OR_RECEIPT': 'PO or receipt',
  'workbench.requirement.CREDIT_NOTE': 'Credit note',
  'workbench.factors': 'Why this order',
  'workbench.factor.evidenceReadiness': 'Evidence readiness',
  'workbench.factor.deadline': 'Deadline pressure',
  'workbench.factor.amountWithinCurrency': 'Amount within currency',
  'workbench.factor.supplierResponsiveness': 'Supplier responsiveness',
  'workbench.factor.recurrence': 'Recurring pattern',
  'workbench.factorNotice':
    'These points order the work queue. They are not a probability of recovery or an expected value.',
  'workbench.potentialNotice':
    'Totals are potential amounts by evidence state. They are not recovered cash or realized savings.',
  'workbench.claimReadyValue': 'Claim-ready value',
  'workbench.claimReadyNotice':
    'Claim-ready means the required evidence kinds are present in our own records. The supplier has not agreed anything.',
  'workbench.urgentDeadlines': 'Deadlines needing attention',
  'workbench.itemsCount': '{count} items',
  'workbench.truncated': 'The queue was truncated to the configured maximum.',
  'workbench.none': 'None',
  'workbench.internal': 'Internal',
  'workbench.action.prepareDraft': 'Prepare draft',
  'workbench.action.requestEvidence': 'Request evidence',
  'workbench.action.copy': 'Copy text',
  'workbench.action.download': 'Download .txt',
  'workbench.action.recordManualSend': 'Record as sent manually',
  'workbench.statusDraft': 'Draft, needs review',
  'workbench.notSent': 'Not sent',
  'workbench.draftPreview': 'Draft preview',
  'workbench.assertion.CONFIRMED_FACT_OUR_RECORDS': 'Our records',
  'workbench.assertion.UNRESOLVED_DISCREPANCY': 'Unresolved',
  'workbench.assertion.REQUESTED_CLARIFICATION': 'Asked',
  'workbench.evidenceAppendix': 'Evidence references ({count})',
  'workbench.integrityNotice':
    'A content hash proves file integrity only. It does not authenticate the source system.',
  'workbench.reviewGate':
    'I have read this draft in full and confirm it reflects our records and makes no claim we cannot support.',
  'workbench.copyFailed': 'Copying failed: {reason}',
  'workbench.manualSendNote': 'Recorded from the recovery workbench after human review.',
  'workbench.manualSendExplainer':
    'Recording a manual send only writes a case event. The message itself must be sent by a person from your own mail or portal.',
  'workbench.digest.new': 'New',
  'workbench.digest.changed': 'Changed',
  'workbench.digest.cleared': 'Cleared',
  'workbench.digest.openHigh': 'Open high severity',
  'workbench.digest.runLine': 'Run {run} · {at} · trigger {trigger}',
  'workbench.digest.recurring': 'Recurring patterns',
  'workbench.digest.recurringLine': 'seen in {count} runs (first {first}, last {last})',
  'workbench.digest.actions': 'Suggested actions for review',
  'workbench.actionDraftOnly': 'Draft task only',
  'workbench.findingState.NEW': 'New',
  'workbench.findingState.PERSISTING': 'Still open',
  'workbench.findingState.CHANGED': 'Changed',
  'workbench.findingState.IMPROVED': 'Improved',
  'workbench.findingState.CLEARED': 'Cleared',
  'workbench.findingState.SUPPRESSED_REVIEWED': 'Reviewed',
  'workbench.reviewState.UNREVIEWED': 'Unreviewed',
  'workbench.reviewState.ACKNOWLEDGED': 'Acknowledged',
  'workbench.reviewState.UNDER_REVIEW': 'Under review',
  'workbench.reviewState.ACCEPTED_RISK': 'Accepted risk',
  'workbench.reviewState.RESOLVED': 'Resolved',
  'workbench.kind.SUPPLIER_RECONCILIATION_PACK': 'Reconciliation pack',
  'workbench.kind.STATEMENT_CLARIFICATION_REQUEST': 'Statement clarification',
  'workbench.kind.CREDIT_NOTE_INQUIRY': 'Credit note query',
  'workbench.kind.OVERPAYMENT_INQUIRY': 'Payment allocation query',
  'workbench.kind.FORMAL_CLAIM_LETTER': 'Credit request letter',
  'workbench.kind.CONTINUOUS_CONTROL_DIGEST': 'Control digest',
});

const ES = Object.freeze({
  'workbench.title': 'Mesa de recuperación',
  'workbench.scopeLine': 'Tenant {tenant} · cliente {client} · entidad {entity}',
  'workbench.noScope': 'No hay ámbito seleccionado.',
  'workbench.asOfLine': 'A fecha de {date}',
  'workbench.languageGroup': 'Idioma del documento',
  'workbench.language.en': 'EN',
  'workbench.language.es': 'ES',
  'workbench.language.ar': 'AR',
  'workbench.refresh': 'Recalcular',
  'workbench.scopeErrorTitle': 'Se han bloqueado datos de otro ámbito',
  'workbench.scopeErrorBody':
    'Los registros facilitados a este panel no pertenecen todos al tenant, cliente y entidad legal seleccionados. No se muestra ningún dato financiero.',
  'workbench.draftOnlyTitle': 'Solo borradores',
  'workbench.draftOnlyBody':
    'Las comunicaciones a proveedor preparadas aquí son borradores locales. No se envía nada, no se modifica ningún registro del ERP y no se ejecuta ningún pago.',
  'workbench.monitoringTitle': 'Modo de supervisión',
  'workbench.monitoringOnDemand':
    'Los controles se ejecutan bajo demanda al recalcular o importar datos nuevos. No hay supervisión en tiempo real porque no hay ninguna fuente de eventos conectada.',
  'workbench.monitoringEventDriven':
    'Hay una fuente de eventos conectada, por lo que las ejecuciones de control pueden dispararse al llegar datos nuevos.',
  'workbench.integrationTitle': 'Estado de integración con la plataforma',
  'workbench.integrationRequiredPresent':
    'Se han facilitado todas las interfaces de plataforma requeridas para esta sesión.',
  'workbench.integrationRequiredMissing':
    'No se han facilitado {count} interfaz/interfaces requeridas. Las funciones dependientes permanecen no disponibles en lugar de suponer nada.',
  'workbench.integrationUnverified':
    'Las formas de las interfaces las declara este módulo y no se han verificado aquí de forma independiente.',
  'workbench.integrationAssumptions': 'Supuestos de integración abiertos ({count})',
  'workbench.tab.priorities': 'Prioridades',
  'workbench.tab.evidence': 'Preparación de evidencia',
  'workbench.tab.communications': 'Borradores de comunicación',
  'workbench.tab.controlDigest': 'Resumen de control',
  'workbench.empty.priorities':
    'No hay partidas de recuperación priorizadas. Ejecute una sesión de conciliación para poblar esta cola.',
  'workbench.empty.evidence': 'No hay evaluaciones de evidencia para este periodo.',
  'workbench.empty.communications':
    'Todavía no hay borradores. Prepare uno desde la lista de prioridades.',
  'workbench.empty.draftSelection': 'Seleccione un borrador para previsualizarlo.',
  'workbench.empty.controlDigest': 'Aún no se ha ejecutado ningún control en este ámbito.',
  'workbench.priorities.caption':
    'Trabajo de recuperación ordenado por preparación de evidencia, plazo facilitado, importe dentro de su propia divisa, capacidad de respuesta del proveedor y recurrencia.',
  'workbench.evidence.caption':
    'Evidencia requerida para cada partida de recuperación y lo que todavía falta.',
  'workbench.digest.caption':
    'Hallazgos de control de la última ejecución, con su estado de cambio.',
  'workbench.col.band': 'Prioridad',
  'workbench.col.type': 'Tipo',
  'workbench.col.supplier': 'Proveedor',
  'workbench.col.amount': 'Importe',
  'workbench.col.readiness': 'Evidencia',
  'workbench.col.deadline': 'Plazo',
  'workbench.col.score': 'Orden',
  'workbench.col.nextStep': 'Siguiente paso',
  'workbench.col.actions': 'Acciones',
  'workbench.col.requirements': 'Cumplida',
  'workbench.col.missing': 'Falta',
  'workbench.col.state': 'Estado',
  'workbench.col.severity': 'Severidad',
  'workbench.col.domain': 'Control',
  'workbench.col.description': 'Hallazgo',
  'workbench.col.review': 'Revisión',
  'workbench.band.DO_FIRST': 'Hacer primero',
  'workbench.band.DO_NEXT': 'Hacer después',
  'workbench.band.EVIDENCE_FIRST': 'Evidencia primero',
  'workbench.band.WATCH': 'Vigilar',
  'workbench.readiness.CLAIM_READY': 'Lista para reclamar',
  'workbench.readiness.NEARLY_READY': 'Casi lista',
  'workbench.readiness.NEEDS_EVIDENCE': 'Falta evidencia',
  'workbench.readiness.INSUFFICIENT': 'Insuficiente',
  'workbench.deadline.UNKNOWN': 'Plazo desconocido',
  'workbench.deadline.COMFORTABLE': 'En plazo',
  'workbench.deadline.APPROACHING': 'Próximo',
  'workbench.deadline.URGENT': 'Urgente',
  'workbench.deadline.LAPSED': 'Vencido',
  'workbench.deadlineDays': '{state} · {days} días',
  'workbench.requirement.SOURCE_DOCUMENT': 'Documento de origen',
  'workbench.requirement.INTEGRITY_HASH': 'Hash de integridad',
  'workbench.requirement.SUPPLIER_STATEMENT_LINE': 'Línea de extracto',
  'workbench.requirement.PAYMENT_RECORD': 'Registro de pago',
  'workbench.requirement.BANK_SUPPORT': 'Evidencia bancaria',
  'workbench.requirement.PO_OR_RECEIPT': 'Pedido o albarán',
  'workbench.requirement.CREDIT_NOTE': 'Abono',
  'workbench.factors': 'Por qué este orden',
  'workbench.factor.evidenceReadiness': 'Preparación de evidencia',
  'workbench.factor.deadline': 'Presión de plazo',
  'workbench.factor.amountWithinCurrency': 'Importe dentro de la divisa',
  'workbench.factor.supplierResponsiveness': 'Respuesta del proveedor',
  'workbench.factor.recurrence': 'Patrón recurrente',
  'workbench.factorNotice':
    'Estos puntos ordenan la cola de trabajo. No son una probabilidad de recuperación ni un valor esperado.',
  'workbench.potentialNotice':
    'Los totales son importes potenciales según el estado de evidencia. No son efectivo recuperado ni ahorros realizados.',
  'workbench.claimReadyValue': 'Valor listo para reclamar',
  'workbench.claimReadyNotice':
    'Listo para reclamar significa que los tipos de evidencia requeridos están en nuestros propios registros. El proveedor no ha aceptado nada.',
  'workbench.urgentDeadlines': 'Plazos que requieren atención',
  'workbench.itemsCount': '{count} partidas',
  'workbench.truncated': 'La cola se ha truncado al máximo configurado.',
  'workbench.none': 'Ninguna',
  'workbench.internal': 'Interno',
  'workbench.action.prepareDraft': 'Preparar borrador',
  'workbench.action.requestEvidence': 'Solicitar evidencia',
  'workbench.action.copy': 'Copiar texto',
  'workbench.action.download': 'Descargar .txt',
  'workbench.action.recordManualSend': 'Registrar envío manual',
  'workbench.statusDraft': 'Borrador, requiere revisión',
  'workbench.notSent': 'No enviado',
  'workbench.draftPreview': 'Vista previa del borrador',
  'workbench.assertion.CONFIRMED_FACT_OUR_RECORDS': 'Nuestros registros',
  'workbench.assertion.UNRESOLVED_DISCREPANCY': 'Sin resolver',
  'workbench.assertion.REQUESTED_CLARIFICATION': 'Consultado',
  'workbench.evidenceAppendix': 'Referencias de evidencia ({count})',
  'workbench.integrityNotice':
    'Un hash de contenido solo prueba la integridad del archivo. No autentica el sistema de origen.',
  'workbench.reviewGate':
    'He leído el borrador completo y confirmo que refleja nuestros registros y no afirma nada que no podamos sustentar.',
  'workbench.copyFailed': 'Error al copiar: {reason}',
  'workbench.manualSendNote':
    'Registrado desde la mesa de recuperación tras revisión humana.',
  'workbench.manualSendExplainer':
    'Registrar un envío manual solo escribe un evento del caso. El mensaje debe enviarlo una persona desde su propio correo o portal.',
  'workbench.digest.new': 'Nuevos',
  'workbench.digest.changed': 'Cambiados',
  'workbench.digest.cleared': 'Resueltos',
  'workbench.digest.openHigh': 'Alta severidad abierta',
  'workbench.digest.runLine': 'Ejecución {run} · {at} · disparador {trigger}',
  'workbench.digest.recurring': 'Patrones recurrentes',
  'workbench.digest.recurringLine':
    'visto en {count} ejecuciones (primera {first}, última {last})',
  'workbench.digest.actions': 'Acciones sugeridas para revisión',
  'workbench.actionDraftOnly': 'Solo tarea en borrador',
  'workbench.findingState.NEW': 'Nuevo',
  'workbench.findingState.PERSISTING': 'Sigue abierto',
  'workbench.findingState.CHANGED': 'Cambiado',
  'workbench.findingState.IMPROVED': 'Mejorado',
  'workbench.findingState.CLEARED': 'Resuelto',
  'workbench.findingState.SUPPRESSED_REVIEWED': 'Revisado',
  'workbench.reviewState.UNREVIEWED': 'Sin revisar',
  'workbench.reviewState.ACKNOWLEDGED': 'Reconocido',
  'workbench.reviewState.UNDER_REVIEW': 'En revisión',
  'workbench.reviewState.ACCEPTED_RISK': 'Riesgo aceptado',
  'workbench.reviewState.RESOLVED': 'Resuelto',
  'workbench.kind.SUPPLIER_RECONCILIATION_PACK': 'Pack de conciliación',
  'workbench.kind.STATEMENT_CLARIFICATION_REQUEST': 'Aclaración de extracto',
  'workbench.kind.CREDIT_NOTE_INQUIRY': 'Consulta de abono',
  'workbench.kind.OVERPAYMENT_INQUIRY': 'Consulta de aplicación de pago',
  'workbench.kind.FORMAL_CLAIM_LETTER': 'Carta de solicitud de abono',
  'workbench.kind.CONTINUOUS_CONTROL_DIGEST': 'Resumen de control',
});

const AR = Object.freeze({
  'workbench.title': 'منصة الاسترداد',
  'workbench.scopeLine': 'المستأجر {tenant} · العميل {client} · الكيان {entity}',
  'workbench.noScope': 'لم يتم اختيار نطاق.',
  'workbench.asOfLine': 'حتى تاريخ {date}',
  'workbench.languageGroup': 'لغة المستند',
  'workbench.language.en': 'EN',
  'workbench.language.es': 'ES',
  'workbench.language.ar': 'AR',
  'workbench.refresh': 'إعادة الاحتساب',
  'workbench.scopeErrorTitle': 'تم حجب بيانات من نطاق آخر',
  'workbench.scopeErrorBody':
    'السجلات المقدمة لهذه اللوحة لا تعود جميعها إلى المستأجر والعميل والكيان القانوني المحدد. لا تُعرض أي بيانات مالية.',
  'workbench.draftOnlyTitle': 'مسودات فقط',
  'workbench.draftOnlyBody':
    'مراسلات الموردين المُعدة هنا مسودات محلية. لا يُرسل شيء، ولا يُعدَّل أي سجل في نظام ERP، ولا يُنفَّذ أي دفع.',
  'workbench.monitoringTitle': 'نمط المتابعة',
  'workbench.monitoringOnDemand':
    'تعمل الضوابط عند الطلب عند إعادة الاحتساب أو استيراد بيانات جديدة. لا توجد متابعة لحظية لعدم اتصال أي مصدر أحداث.',
  'workbench.monitoringEventDriven':
    'يوجد مصدر أحداث متصل، لذا يمكن تشغيل دورات الرقابة عند وصول بيانات جديدة.',
  'workbench.integrationTitle': 'حالة التكامل مع المنصة',
  'workbench.integrationRequiredPresent':
    'تم توفير جميع واجهات المنصة المطلوبة لهذه الجلسة.',
  'workbench.integrationRequiredMissing':
    'لم يتم توفير {count} من الواجهات المطلوبة. تبقى الوظائف المعتمدة عليها غير متاحة بدلاً من الافتراض.',
  'workbench.integrationUnverified':
    'أشكال الواجهات معلنة من هذه الوحدة ولم تُتحقق بشكل مستقل هنا.',
  'workbench.integrationAssumptions': 'افتراضات تكامل مفتوحة ({count})',
  'workbench.tab.priorities': 'الأولويات',
  'workbench.tab.evidence': 'جاهزية الأدلة',
  'workbench.tab.communications': 'مسودات المراسلات',
  'workbench.tab.controlDigest': 'ملخص الرقابة',
  'workbench.empty.priorities':
    'لا توجد بنود استرداد مرتبة. شغّل جلسة تسوية لتعبئة هذه القائمة.',
  'workbench.empty.evidence': 'لا توجد تقييمات جاهزية أدلة لهذه الفترة.',
  'workbench.empty.communications': 'لا توجد مسودات بعد. جهّز واحدة من قائمة الأولويات.',
  'workbench.empty.draftSelection': 'اختر مسودة لمعاينتها.',
  'workbench.empty.controlDigest': 'لم تُنفَّذ أي دورة رقابة لهذا النطاق بعد.',
  'workbench.priorities.caption':
    'أعمال الاسترداد مرتبة حسب جاهزية الأدلة والمهلة المقدمة والمبلغ ضمن عملته وسرعة استجابة المورد والتكرار.',
  'workbench.evidence.caption': 'الأدلة المطلوبة لكل بند استرداد وما ينقص منها.',
  'workbench.digest.caption': 'نتائج الرقابة في آخر دورة مع حالة التغير.',
  'workbench.col.band': 'الأولوية',
  'workbench.col.type': 'النوع',
  'workbench.col.supplier': 'المورد',
  'workbench.col.amount': 'المبلغ',
  'workbench.col.readiness': 'الأدلة',
  'workbench.col.deadline': 'المهلة',
  'workbench.col.score': 'الترتيب',
  'workbench.col.nextStep': 'الخطوة التالية',
  'workbench.col.actions': 'إجراءات',
  'workbench.col.requirements': 'مستوفى',
  'workbench.col.missing': 'ناقص',
  'workbench.col.state': 'الحالة',
  'workbench.col.severity': 'الخطورة',
  'workbench.col.domain': 'الضابط',
  'workbench.col.description': 'النتيجة',
  'workbench.col.review': 'المراجعة',
  'workbench.band.DO_FIRST': 'ابدأ بها',
  'workbench.band.DO_NEXT': 'التالية',
  'workbench.band.EVIDENCE_FIRST': 'الأدلة أولاً',
  'workbench.band.WATCH': 'للمتابعة',
  'workbench.readiness.CLAIM_READY': 'جاهزة للمطالبة',
  'workbench.readiness.NEARLY_READY': 'شبه جاهزة',
  'workbench.readiness.NEEDS_EVIDENCE': 'تحتاج أدلة',
  'workbench.readiness.INSUFFICIENT': 'غير كافية',
  'workbench.deadline.UNKNOWN': 'المهلة غير معروفة',
  'workbench.deadline.COMFORTABLE': 'ضمن المهلة',
  'workbench.deadline.APPROACHING': 'تقترب',
  'workbench.deadline.URGENT': 'عاجلة',
  'workbench.deadline.LAPSED': 'انقضت',
  'workbench.deadlineDays': '{state} · {days} يوماً',
  'workbench.requirement.SOURCE_DOCUMENT': 'مستند المصدر',
  'workbench.requirement.INTEGRITY_HASH': 'بصمة السلامة',
  'workbench.requirement.SUPPLIER_STATEMENT_LINE': 'بند الكشف',
  'workbench.requirement.PAYMENT_RECORD': 'سجل الدفع',
  'workbench.requirement.BANK_SUPPORT': 'أدلة بنكية',
  'workbench.requirement.PO_OR_RECEIPT': 'أمر شراء أو إشعار استلام',
  'workbench.requirement.CREDIT_NOTE': 'إشعار دائن',
  'workbench.factors': 'سبب هذا الترتيب',
  'workbench.factor.evidenceReadiness': 'جاهزية الأدلة',
  'workbench.factor.deadline': 'ضغط المهلة',
  'workbench.factor.amountWithinCurrency': 'المبلغ ضمن العملة',
  'workbench.factor.supplierResponsiveness': 'استجابة المورد',
  'workbench.factor.recurrence': 'نمط متكرر',
  'workbench.factorNotice':
    'هذه النقاط ترتب قائمة العمل فقط، وليست احتمال استرداد ولا قيمة متوقعة.',
  'workbench.potentialNotice':
    'الإجماليات مبالغ محتملة بحسب حالة الأدلة، وليست نقداً مستردًا ولا وفورات محققة.',
  'workbench.claimReadyValue': 'القيمة الجاهزة للمطالبة',
  'workbench.claimReadyNotice':
    'الجاهزية للمطالبة تعني توفر أنواع الأدلة المطلوبة في سجلاتنا نحن. ولم يوافق المورد على شيء.',
  'workbench.urgentDeadlines': 'مهل تحتاج متابعة',
  'workbench.itemsCount': '{count} بنداً',
  'workbench.truncated': 'تم اقتطاع القائمة عند الحد الأقصى المُهيأ.',
  'workbench.none': 'لا شيء',
  'workbench.internal': 'داخلي',
  'workbench.action.prepareDraft': 'إعداد مسودة',
  'workbench.action.requestEvidence': 'طلب أدلة',
  'workbench.action.copy': 'نسخ النص',
  'workbench.action.download': 'تنزيل ملف نصي',
  'workbench.action.recordManualSend': 'تسجيل إرسال يدوي',
  'workbench.statusDraft': 'مسودة بحاجة لمراجعة',
  'workbench.notSent': 'لم تُرسل',
  'workbench.draftPreview': 'معاينة المسودة',
  'workbench.assertion.CONFIRMED_FACT_OUR_RECORDS': 'سجلاتنا',
  'workbench.assertion.UNRESOLVED_DISCREPANCY': 'غير مسوّى',
  'workbench.assertion.REQUESTED_CLARIFICATION': 'استفسار',
  'workbench.evidenceAppendix': 'مراجع الأدلة ({count})',
  'workbench.integrityNotice':
    'بصمة المحتوى تثبت سلامة الملف فقط، ولا تثبت صحة النظام المصدر.',
  'workbench.reviewGate':
    'قرأت المسودة كاملة وأؤكد أنها تعكس سجلاتنا ولا تتضمن أي ادعاء لا نستطيع دعمه.',
  'workbench.copyFailed': 'فشل النسخ: {reason}',
  'workbench.manualSendNote': 'سُجل من منصة الاسترداد بعد مراجعة بشرية.',
  'workbench.manualSendExplainer':
    'تسجيل الإرسال اليدوي يكتب حدثاً في الحالة فقط. أما الرسالة فيجب أن يرسلها شخص من بريدكم أو بوابتكم.',
  'workbench.digest.new': 'جديدة',
  'workbench.digest.changed': 'متغيرة',
  'workbench.digest.cleared': 'مُغلقة',
  'workbench.digest.openHigh': 'خطورة عالية مفتوحة',
  'workbench.digest.runLine': 'دورة {run} · {at} · المُشغّل {trigger}',
  'workbench.digest.recurring': 'أنماط متكررة',
  'workbench.digest.recurringLine':
    'ظهر في {count} دورات (الأولى {first}، الأخيرة {last})',
  'workbench.digest.actions': 'إجراءات مقترحة للمراجعة',
  'workbench.actionDraftOnly': 'مهمة مسودة فقط',
  'workbench.findingState.NEW': 'جديدة',
  'workbench.findingState.PERSISTING': 'ما زالت مفتوحة',
  'workbench.findingState.CHANGED': 'تغيرت',
  'workbench.findingState.IMPROVED': 'تحسنت',
  'workbench.findingState.CLEARED': 'أُغلقت',
  'workbench.findingState.SUPPRESSED_REVIEWED': 'تمت مراجعتها',
  'workbench.reviewState.UNREVIEWED': 'دون مراجعة',
  'workbench.reviewState.ACKNOWLEDGED': 'تم الاطلاع',
  'workbench.reviewState.UNDER_REVIEW': 'قيد المراجعة',
  'workbench.reviewState.ACCEPTED_RISK': 'مخاطرة مقبولة',
  'workbench.reviewState.RESOLVED': 'مُسوّاة',
  'workbench.kind.SUPPLIER_RECONCILIATION_PACK': 'حزمة تسوية',
  'workbench.kind.STATEMENT_CLARIFICATION_REQUEST': 'إيضاح كشف',
  'workbench.kind.CREDIT_NOTE_INQUIRY': 'استفسار إشعار دائن',
  'workbench.kind.OVERPAYMENT_INQUIRY': 'استفسار تخصيص دفعة',
  'workbench.kind.FORMAL_CLAIM_LETTER': 'خطاب طلب إشعار دائن',
  'workbench.kind.CONTINUOUS_CONTROL_DIGEST': 'ملخص الرقابة',
});

export const RECOVERY_WORKBENCH_MESSAGES = Object.freeze({
  en: EN,
  es: ES,
  ar: AR,
});

// Resolves a key with an explicit English fallback so an untranslated key is
// never rendered raw to an accountant.
export function translateWorkbench(locale, key, variables = {}) {
  const normalized = normalizeWorkbenchLocale(locale);
  const bundle = RECOVERY_WORKBENCH_MESSAGES[normalized] || EN;
  const template = bundle[key] ?? EN[key] ?? key;

  return String(template).replace(/\{([A-Za-z0-9_]+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(variables, name)
      ? String(variables[name])
      : '',
  );
}

// Lets the existing locale registry absorb these keys without duplicating them.
// Existing keys win, so nothing already shipped is overwritten.
export function mergeRecoveryWorkbenchKeys(existingBundlesByLocale = {}) {
  const merged = {};

  for (const locale of RECOVERY_WORKBENCH_LOCALES) {
    merged[locale] = Object.freeze({
      ...RECOVERY_WORKBENCH_MESSAGES[locale],
      ...(existingBundlesByLocale[locale] || {}),
    });
  }

  for (const [locale, bundle] of Object.entries(existingBundlesByLocale)) {
    if (!merged[locale]) {
      merged[locale] = bundle;
    }
  }

  return Object.freeze(merged);
}

export function listMissingWorkbenchKeys(locale) {
  const normalized = normalizeWorkbenchLocale(locale);
  const bundle = RECOVERY_WORKBENCH_MESSAGES[normalized] || {};

  return Object.freeze(
    Object.keys(EN).filter((key) => !Object.prototype.hasOwnProperty.call(bundle, key)),
  );
}
