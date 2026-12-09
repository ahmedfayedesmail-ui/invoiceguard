// Synthetic Multi-Client Gestoria Forensic Portfolio for Zero-IT Demonstration
// Covers full 10-category forensic audit (Client 1) and partial 5-category evidence-gap scenario (Client 2).
// NOTE: Strictly synthetic evaluation data — NEVER real customer records or realized financial value.

import { TRUTH_SOURCE_CATEGORY } from '../contracts.js';

export const SYNTHETIC_GESTORIA_FORENSIC_PORTFOLIO = Object.freeze({
  portfolioId: 'SYNTH_GESTORIA_MADRID_FORENSIC_V1',
  gestoriaFirmName: 'Asesoria Fiscal & Control Madrid S.L. (Synthetic Demo)',
  isSyntheticDemo: true,
  disclaimer: 'SYNTHETIC_FORENSIC_DEMO_NOT_REAL_CUSTOMER_DATA',
  clients: [
    {
      clientWorkspaceId: 'CLIENT_IBERIA_MFG',
      clientName: 'Iberia Manufactura Industrial S.L.',
      legalEntityId: 'ES_IBERIA_MFG_SL',
      jurisdiction: 'ES',
      baseCurrency: 'EUR',
      sources: [
        {
          sourceId: 'ib_supplier_master',
          filename: 'supplier_master.csv',
          category: TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER,
          rawText: [
            'supplier_id,supplier_name,tax_id,iban,previous_iban,bank_change_date,bank_change_verified,bank_verification_ref,contract_id,ceiling_amount,payment_terms_days',
            'SUP-101,Acero Norte S.L.,ESB10111222,ES9121000418450200051111,,,true,KYC-2026-01,CTR-ACERO-26,150000.00,30',
            'SUP-102,Logistica Mediterraneo S.A.,ESA20222333,ES7700491500051234569999,ES1200491500051234560000,2026-09-28,false,,CTR-LOG-26,80000.00,30',
            'SUP-103,acero norte servicios s.l.u.,ESB99887766,ES9121000418450200051111,,,true,KYC-2026-09,,,30',
            'SUP-104,Suministros Quimicos Centro S.L.,ESB30333444,ES4401822370410201555555,,,true,KYC-2026-02,,,45',
            'SUP-105,Consultoria Energia Sur S.L.,ESB40444555,ES6620381001506000777777,,,true,KYC-2026-03,,,30',
          ].join('\n'),
        },
        {
          sourceId: 'ib_purchase_orders',
          filename: 'purchase_orders.csv',
          category: TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS,
          rawText: [
            'po_id,po_line,supplier_id,supplier_name,item_code,description,qty_ordered,unit_price,po_total,currency,issue_date,requester_id,requires_receipt',
            'PO-5001,1,SUP-101,Acero Norte S.L.,STL-40,Structural Steel Beams,100,120.00,12000.00,EUR,2026-08-10,REQ-MARTA,true',
            'PO-5002,1,SUP-102,Logistica Mediterraneo S.A.,FRT-01,Iberia Freight Contract,1,4200.00,4200.00,EUR,2026-09-01,REQ-CARLOS,false',
            'PO-5003,1,SUP-104,Suministros Quimicos Centro S.L.,CHM-9,Industrial Solvent Drums,50,210.00,10500.00,EUR,2026-09-12,REQ-ANA,true',
          ].join('\n'),
        },
        {
          sourceId: 'ib_receipts',
          filename: 'receipts.csv',
          category: TRUTH_SOURCE_CATEGORY.RECEIPTS,
          rawText: [
            'receipt_id,po_id,po_line,supplier_id,qty_received,receipt_date',
            'GRN-801,PO-5001,1,SUP-101,80,2026-08-20',
            'GRN-802,PO-5003,1,SUP-104,50,2026-09-16',
          ].join('\n'),
        },
        {
          sourceId: 'ib_supplier_invoices',
          filename: 'supplier_invoices.csv',
          category: TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES,
          rawText: [
            'invoice_id,invoice_line,supplier_id,supplier_name,tax_id,po_id,po_line,receipt_id,qty_invoiced,billed_unit_price,charge_type,net_amount,tax_amount,gross_amount,currency,issue_date,received_date,due_date,beneficiary_iban',
            'INV-9001,1,SUP-101,Acero Norte S.L.,ESB10111222,PO-5001,1,GRN-801,100,135.00,ITEM,13500.00,2835.00,16335.00,EUR,2026-08-22,2026-08-23,2026-09-21,ES9121000418450200051111',
            'INV-9002,1,SUP-101,Acero Norte S.L.,ESB10111222,PO-5001,1,GRN-801,,135.00,FREIGHT_SURCHARGE,350.00,73.50,423.50,EUR,2026-08-24,2026-08-24,2026-09-23,ES9121000418450200051111',
            'INV-9003,1,SUP-101,Acero Norte S.L.,ESB10111222,PO-5001,1,GRN-801,,135.00,FREIGHT_SURCHARGE,350.00,73.50,423.50,EUR,2026-08-25,2026-08-25,2026-09-24,ES9121000418450200051111',
            'INV-9041,1,SUP-104,Suministros Quimicos Centro S.L.,ESB30333444,PO-5003,1,GRN-802,50,210.00,ITEM,10500.00,2205.00,12705.00,EUR,2026-09-18,2026-09-18,2026-11-02,ES4401822370410201555555',
            'INV-9O41,1,SUP-104,Suministros Quimicos Centro S.L.,ESB30333444,,,,,10500.00,2205.00,12705.00,EUR,2026-09-21,2026-09-21,2026-11-05,ES4401822370410201555555',
            'INV-9041-DUP,1,SUP-103,Acero Norte Servicios SLU,ESB99887766,,,,,13500.00,2835.00,16335.00,EUR,2026-08-23,2026-08-24,2026-09-22,ES9121000418450200051111',
            'INV-9100,1,SUP-102,Logistica Mediterraneo S.A.,ESA20222333,PO-5002,1,,1,4200.00,ITEM,4200.00,882.00,5082.00,EUR,2026-08-25,2026-08-25,2026-09-24,ES7700491500051234569999',
            'INV-9201,1,SUP-105,Consultoria Energia Sur S.L.,ESB40444555,,,,,,,6200.00,0.00,6200.00,EUR,2026-09-10,2026-09-10,2026-10-10,ES6620381001506000777777',
            'INV-9202,1,SUP-105,Consultoria Energia Sur S.L.,ESB40444555,,,,,,,6100.00,0.00,6100.00,EUR,2026-09-11,2026-09-11,2026-10-11,ES6620381001506000777777',
          ].join('\n'),
        },
        {
          sourceId: 'ib_credit_notes',
          filename: 'credit_notes.csv',
          category: TRUTH_SOURCE_CATEGORY.CREDIT_NOTES,
          rawText: [
            'credit_note_id,original_invoice,supplier_id,supplier_name,gross_amount,currency,issue_date',
            'CN-701,INV-9041,SUP-104,Suministros Quimicos Centro S.L.,-1200.00,EUR,2026-09-22',
          ].join('\n'),
        },
        {
          sourceId: 'ib_approvals',
          filename: 'approvals.csv',
          category: TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS,
          rawText: [
            'approval_id,target_doc,approver_id,approver_name,approver_role,requester_id,policy_limit,approval_status,approved_at,currency',
            'APP-01,INV-9001,APP-DIR,Director Jorge,DEPT_DIRECTOR,REQ-MARTA,10000.00,APPROVED,2026-08-29,EUR',
            'APP-02,INV-9041,APP-MGR,Gerente Lucia,FINANCE_MANAGER,REQ-ANA,15000.00,APPROVED,2026-09-20,EUR',
            'APP-03,INV-9201,APP-SELF,Consultor Luis,PROJECT_LEAD,REQ-SELF,8000.00,APPROVED,2026-09-12,EUR',
          ].join('\n'),
        },
        {
          sourceId: 'ib_ap_ledger',
          filename: 'ap_ledger.csv',
          category: TRUTH_SOURCE_CATEGORY.AP_LEDGER,
          rawText: [
            'ledger_entry_id,voucher_ref,invoice_id,supplier_id,posting_date,gross_amount,open_balance,currency',
            'AP-301,VCH-8801,INV-9041,SUP-104,2026-09-19,12705.00,0.00,EUR',
            'AP-302,VCH-8809,INV-9001,SUP-101,2026-08-24,16335.00,16335.00,EUR',
            'AP-303,VCH-8810,INV-9001,SUP-101,2026-08-26,16335.00,16335.00,EUR',
          ].join('\n'),
        },
        {
          sourceId: 'ib_payment_runs',
          filename: 'payment_runs.csv',
          category: TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS,
          rawText: [
            'payment_run_id,payment_instruction_id,payment_tx_id,supplier_id,invoice_refs,payment_status,scheduled_date,value_date,gross_amount,currency,end_to_end_id,beneficiary_iban',
            'RUN-2026-09,PINSTR-401,PTX-401,SUP-104,INV-9041,EXECUTED,2026-09-24,2026-09-25,12705.00,EUR,E2E-PTX-401,ES4401822370410201555555',
            'RUN-2026-09,PINSTR-402,PTX-402,SUP-104,INV-9041,EXECUTED,2026-09-27,2026-09-27,12705.00,EUR,E2E-PTX-402,ES4401822370410201555555',
            'RUN-2026-10,PINSTR-403,,SUP-102,INV-9100,SCHEDULED,2026-10-05,,5082.00,EUR,E2E-PTX-403,ES7700491500051234569999',
            'RUN-2026-10,PINSTR-404,,SUP-101,INV-9001,SCHEDULED,2026-10-06,,16335.00,EUR,E2E-PTX-404,ES9121000418450200051111',
            'RUN-2026-10,PINSTR-405,PTX-405,SUP-105,INV-9201,EXECUTED,2026-09-15,2026-09-15,6200.00,USD,E2E-PTX-405,ES6620381001506000777777',
          ].join('\n'),
        },
        {
          sourceId: 'ib_bank_statements',
          filename: 'bank_statements.csv',
          category: TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS,
          rawText: [
            'statement_id,statement_line_id,company_iban,counterparty_name,beneficiary_iban,end_to_end_id,payment_tx_id,value_date,gross_amount,currency,remittance_info',
            'STMT-09,BSTMT-901,ES1121000418450200050000,Suministros Quimicos Centro S.L.,ES4401822370410201555555,E2E-PTX-401,PTX-401,2026-09-25,-12705.00,EUR,Pago INV-9041',
            'STMT-09,BSTMT-902,ES1121000418450200050000,Suministros Quimicos Centro S.L.,ES4401822370410201555555,E2E-PTX-402,PTX-402,2026-09-27,-12705.00,EUR,Pago INV-9041 segunda ejecucion',
            'STMT-09,BSTMT-903,ES1121000418450200050000,Consultoria Offshore Manual,,WIRE-MANUAL-77,,2026-09-29,-3500.00,EUR,Urgent Advisory Wire',
          ].join('\n'),
        },
        {
          sourceId: 'ib_gl_postings',
          filename: 'gl_postings.csv',
          category: TRUTH_SOURCE_CATEGORY.GL_POSTINGS,
          rawText: [
            'ledger_entry_id,gl_account,cost_center,invoice_id,posting_date,debit_amount,currency',
            'GL-701,600001,CC-PROD,INV-9001,2026-08-23,13500.00,EUR',
            'GL-702,601000,CC-CHEM,INV-9041,2026-09-18,10500.00,EUR',
          ].join('\n'),
        },
      ],
    },
    {
      clientWorkspaceId: 'CLIENT_LEVANTE_LOG',
      clientName: 'Levante Logistica Frigorifica S.A.',
      legalEntityId: 'ES_LEVANTE_LOG_SA',
      jurisdiction: 'ES',
      baseCurrency: 'EUR',
      sources: [
        {
          sourceId: 'lv_supplier_master',
          filename: 'supplier_master.csv',
          category: TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER,
          rawText: [
            'supplier_id,supplier_name,tax_id,iban',
            'SUP-L1,Taller Diesel Valencia S.L.,ESB50111999,ES2121000818450200091111',
            'SUP-L2,Frio Industrial Levante S.L.,ESB50222888,ES3300491500051234561111',
          ].join('\n'),
        },
        {
          sourceId: 'lv_purchase_orders',
          filename: 'purchase_orders.csv',
          category: TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS,
          rawText: [
            'po_id,po_line,supplier_id,supplier_name,item_code,qty_ordered,unit_price,po_total,currency,issue_date',
            'PO-L10,1,SUP-L1,Taller Diesel Valencia S.L.,MAINT-TRUCK,10,400.00,4000.00,EUR,2026-09-02',
          ].join('\n'),
        },
        {
          sourceId: 'lv_supplier_invoices',
          filename: 'supplier_invoices.csv',
          category: TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES,
          rawText: [
            'invoice_id,invoice_line,supplier_id,supplier_name,tax_id,po_id,po_line,qty_invoiced,billed_unit_price,net_amount,tax_amount,gross_amount,currency,issue_date,due_date',
            'INV-LV-1,1,SUP-L1,Taller Diesel Valencia S.L.,ESB50111999,PO-L10,1,10,450.00,4500.00,945.00,5445.00,EUR,2026-09-05,2026-10-05',
            'INV-LV-2,1,SUP-L2,Frio Industrial Levante S.L.,ESB50222888,,,,,2400.00,504.00,2904.00,EUR,2026-09-12,2026-10-12',
          ].join('\n'),
        },
        {
          sourceId: 'lv_payment_runs',
          filename: 'payment_runs.csv',
          category: TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS,
          rawText: [
            'payment_instruction_id,supplier_id,invoice_refs,payment_status,scheduled_date,gross_amount,currency',
            'PINSTR-L1,SUP-L1,INV-LV-1,SCHEDULED,2026-10-04,5445.00,EUR',
            'PINSTR-L2,SUP-L2,INV-LV-2,SCHEDULED,2026-10-04,2904.00,EUR',
          ].join('\n'),
        },
      ],
    },
  ],
});
