// Clearly labeled synthetic multi-object enterprise scenario ("Iberia Industrial & Gestoria Advisory Portfolio")
// Covers Order-to-Cash (O2C), Procure-to-Pay (P2P), M:N object relations, approval bottlenecks,
// rework loops, duplicate vendor billing, 3-way match excess, unbilled deliveries, and Spanish Ley 3/2004 delays.
// NOTE: Strictly synthetic data for engineering & product demonstration — NOT real customer evidence.

export const SYNTHETIC_ENTERPRISE_SCENARIO = Object.freeze({
  scenarioId: 'SYNTH_IBERIA_OC_P2P_O2C_V1',
  isSyntheticDemo: true,
  disclaimer: 'SYNTHETIC_DEMO_DATA_NOT_REAL_CUSTOMER_EVIDENCE',
  title: 'Iberia Industrial S.L. (Multi-Client Gestoria O2C + P2P Diagnostic Demo)',
  tenantContextDefaults: {
    tenantId: 'DEMO_GESTORIA_MADRID_01',
    legalEntityId: 'IBERIA_INDUSTRIAL_SL',
    jurisdiction: 'ES',
    baseCurrency: 'EUR',
    observationCutoffDate: '2026-10-15',
    decimalProfile: 'STRICT_ISO_DOT',
    dateOrder: 'ISO',
  },
  sources: [
    {
      sourceId: 'sales_orders',
      filename: 'sales_orders.csv',
      role: 'SALES_ORDERS',
      rawText: [
        'sales_order_id,order_date,customer_id,customer_name,tax_id,contract_id,channel,payment_terms_days,total_amount,currency',
        'SO-1001,2026-01-05,CLI-A,Talleres Norte S.A.,ESA12345678,CTR-ES-2026,DIRECT_B2B,30,18500.00,EUR',
        'SO-1002,2026-01-12,CLI-B,Logistica Levante S.L.,ESB87654321,CTR-ES-2026,DIRECT_B2B,30,9400.00,EUR',
        'SO-1003,2026-03-01,CLI-C,Metalurgica Sur S.L.,ESB11223344,,PARTNER_CHANNEL,30,6200.00,EUR',
        'SO-1004,2026-04-10,CLI-D,Distribuciones Centro S.A.,ESA44556677,,DIRECT_B2B,30,4500.00,EUR',
        'SO-1005,2026-07-02,CLI-E,Societe Lyon Ind SAS,FR99112233445,,EXPORT_EU,30,7800.00,EUR',
      ].join('\n'),
    },
    {
      sourceId: 'deliveries',
      filename: 'deliveries.csv',
      role: 'DELIVERIES',
      rawText: [
        'delivery_id,order_ref,delivery_date,customer_id,customer_name,tax_id,performance_confirmed,total_amount,currency',
        'DEL-900,SO-1001,2026-01-10,CLI-A,Talleres Norte S.A.,ESA12345678,true,18500.00,EUR',
        'DEL-901,SO-1002,2026-01-18,CLI-B,Logistica Levante S.L.,ESB87654321,true,9400.00,EUR',
        'DEL-902,SO-1003,2026-03-10,CLI-C,Metalurgica Sur S.L.,ESB11223344,true,6200.00,EUR',
        'DEL-903,SO-1004,2026-05-01,CLI-D,Distribuciones Centro S.A.,ESA44556677,true,3100.00,EUR',
        'DEL-904,SO-1004,2026-09-20,CLI-D,Distribuciones Centro S.A.,ESA44556677,true,1400.00,EUR',
        'DEL-905,SO-1005,2026-07-08,CLI-E,Societe Lyon Ind SAS,FR99112233445,true,7800.00,EUR',
      ].join('\n'),
    },
    {
      sourceId: 'ar_invoices',
      filename: 'ar_invoices.csv',
      role: 'SALES_INVOICES',
      rawText: [
        'invoice_id,order_ref,delivery_ref,customer_id,customer_name,tax_id,invoice_date,delivery_date,due_date,jurisdiction,governing_law,debtor_type,performance_confirmed,gross_amount,net_amount,vat_amount,currency,channel',
        'INV-1001,SO-1001,DEL-900,CLI-A,Talleres Norte S.A.,ESA12345678,2026-01-12,2026-01-10,2026-02-09,ES,SPANISH_LAW,PRIVATE_COMMERCIAL,true,18500.00,15289.26,3210.74,EUR,DIRECT_B2B',
        'INV-1002,SO-1002,DEL-901,CLI-B,Logistica Levante S.L.,ESB87654321,2026-01-20,2026-01-18,2026-02-17,ES,SPANISH_LAW,PRIVATE_COMMERCIAL,true,9400.00,7768.60,1631.40,EUR,DIRECT_B2B',
        'INV-1003,SO-1003,DEL-902,CLI-C,Metalurgica Sur S.L.,ESB11223344,2026-03-22,2026-03-10,2026-04-09,ES,SPANISH_LAW,PRIVATE_COMMERCIAL,false,3200.00,2644.63,555.37,EUR,PARTNER_CHANNEL',
        'INV-1004,SO-1003,DEL-902,CLI-C,Metalurgica Sur S.L.,ESB11223344,2026-03-24,2026-03-10,2026-04-09,ES,SPANISH_LAW,PRIVATE_COMMERCIAL,true,3000.00,2479.34,520.66,EUR,PARTNER_CHANNEL',
        'INV-1005,SO-1004,DEL-903,CLI-D,Distribuciones Centro S.A.,ESA44556677,2026-05-03,2026-05-01,2026-05-31,ES,SPANISH_LAW,PRIVATE_COMMERCIAL,true,3100.00,2561.98,538.02,EUR,DIRECT_B2B',
        'INV-1006,SO-1005,DEL-905,CLI-E,Societe Lyon Ind SAS,FR99112233445,2026-07-09,2026-07-08,2026-08-07,FR,FRENCH_LAW,PRIVATE_COMMERCIAL,true,7800.00,7800.00,0.00,EUR,EXPORT_EU',
      ].join('\n'),
    },
    {
      sourceId: 'ar_collections',
      filename: 'ar_collections.csv',
      role: 'AR_PAYMENTS',
      rawText: [
        'payment_id,invoice_refs,customer_name,tax_id,payment_date,paid_amount,currency,event_type,direction',
        'PAY-800,INV-1001,Talleres Norte S.A.,ESA12345678,2026-08-18,18500.00,EUR,PAYMENT,AR',
        'PAY-801,INV-1002,Logistica Levante S.L.,ESB87654321,2026-05-25,9400.00,EUR,PAYMENT,AR',
        'PAY-802,INV-1003;INV-1004,Metalurgica Sur S.L.,ESB11223344,2026-06-15,6200.00,EUR,PAYMENT,AR',
        'PAY-803,INV-1005,Distribuciones Centro S.A.,ESA44556677,2026-07-10,2750.00,EUR,PAYMENT,AR',
        'PAY-804,INV-1006,Societe Lyon Ind SAS,FR99112233445,2026-08-05,7800.00,EUR,PAYMENT,AR',
        'PAY-899,,Distribuciones Centro S.A.,ESA44556677,2026-09-25,350.00,EUR,PAYMENT,AR',
      ].join('\n'),
    },
    {
      sourceId: 'purchase_orders',
      filename: 'purchase_orders_receipts.csv',
      role: 'PURCHASE_ORDERS_RECEIPTS',
      rawText: [
        'po_id,order_date,delivery_ref,delivery_date,qty_ordered,qty_received,supplier_name,tax_id,po_amount,currency,approver_id,channel,approval_limit',
        'PO-5001,2026-06-01,GRN-5001,2026-06-10,100,100,Acero Precision S.L.,ESB55667788,12000.00,EUR,MGR_OPS,RAW_MATERIALS,15000.00',
        'PO-5002,2026-07-01,GRN-5002,2026-07-05,10,10,CloudERP Consulting,ESB66778899,4800.00,EUR,MGR_IT,IT_SERVICES,5000.00',
        'PO-5003,2026-07-02,GRN-5003,2026-07-06,10,10,CloudERP Consulting,ESB66778899,4700.00,EUR,MGR_IT,IT_SERVICES,5000.00',
        'PO-5004,2026-08-18,GRN-5004,2026-08-18,50,50,Transportes Rapidos S.A.,ESA77889900,3600.00,EUR,MGR_LOG,FREIGHT,10000.00',
      ].join('\n'),
    },
    {
      sourceId: 'ap_bills',
      filename: 'ap_supplier_bills_payments.csv',
      role: 'SUPPLIER_INVOICES',
      rawText: [
        'bill_id,doc_type,direction,order_ref,delivery_ref,original_invoice,supplier_name,tax_id,invoice_date,received_at,blocked_at,rework_at,approved_at,paid_at,gross_amount,currency,early_discount_pct,discount_window_days,approver_id,channel,rework_count',
        'BILL-7001A,SUPPLIER_INVOICE,AP,PO-5001,GRN-5001,,Acero Precision S.L.,ESB55667788,2026-06-12,2026-06-12,,,2026-06-15,2026-07-10,8000.00,EUR,,,MGR_OPS,RAW_MATERIALS,0',
        'BILL-7001B,SUPPLIER_INVOICE,AP,PO-5001,GRN-5001,,Acero Precision S.L.,ESB55667788,2026-06-15,2026-06-16,2026-06-18,2026-06-22,2026-06-27,,4850.00,EUR,,,MGR_OPS,RAW_MATERIALS,1',
        'BILL-7002A,SUPPLIER_INVOICE,AP,PO-5002,GRN-5002,,CloudERP Consulting,ESB66778899,2026-07-06,2026-07-06,,,2026-07-08,2026-07-28,4800.00,EUR,,,MGR_IT,IT_SERVICES,0',
        'BILL-7002B,SUPPLIER_INVOICE,AP,PO-5002,GRN-5002,,CloudERP Consulting,ESB66778899,2026-07-09,2026-07-09,2026-07-10,2026-07-14,,,4800.00,EUR,,,MGR_IT,IT_SERVICES,1',
        'BILL-7004,SUPPLIER_INVOICE,AP,PO-5003,GRN-5003,,CloudERP Consulting,ESB66778899,2026-07-07,2026-07-07,2026-07-11,2026-07-16,2026-07-21,2026-07-29,4700.00,EUR,2.5,10,MGR_IT,IT_SERVICES,2',
        'BILL-7005,SUPPLIER_INVOICE,AP,PO-5004,GRN-5004,,Transportes Rapidos S.A.,ESA77889900,2026-08-12,2026-08-12,,,2026-08-20,2026-09-12,3600.00,EUR,,,MGR_LOG,FREIGHT,0',
        'CN-SUP-01,CREDIT_NOTE,AP,,,,Acero Precision S.L.,ESB55667788,2026-08-01,,,,,,,,620.00,EUR,,,MGR_OPS,RAW_MATERIALS,0',
      ].join('\n'),
    },
  ],
});
