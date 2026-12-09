// InvoiceGuard Process Intelligence V1 — Declarative Conformance Engine & Formal Alignment Contract
// Evaluates explicit precedence & SLA rules across O2C and P2P, distinguishes rule origin
// (user-configured vs template vs inferred), separates TRUE_VIOLATION / POSSIBLE_VIOLATION / INSUFFICIENT_DATA,
// and defines the formal reserved interface for Cycle 2 Petri-Net / Inductive Miner alignment.

import { EVENT_TYPE, OBJECT_TYPE, RELATION_QUALIFIER, TIME_PRECISION } from '../../domain/canonical-model.js';
import { parseTimeMs } from '../discovery.js';
import {
  addMoneyToBucket,
  CAPABILITY_TRUTH_STATUS,
  CONFORMANCE_RULE_ORIGIN,
  DEVIATION_VERDICT,
  serializeMoneyBucket,
} from '../contracts.js';

export const FormalAlignmentExtensionContract = Object.freeze({
  contractId: 'INVOICEGUARD_FORMAL_ALIGNMENT_EXT_V1',
  status: CAPABILITY_TRUTH_STATUS.DESIGNED_NOT_IMPLEMENTED,
  plannedAlgorithms: ['INDUCTIVE_MINER_INFREQUENT', 'A_STAR_OPTIMAL_PETRI_NET_ALIGNMENT'],
  requiredInputs: {
    eventLog: 'OCEL 2.0 or canonical ObjectCentricGraph projected per leadObjectType',
    modelArtifact: 'AcceptingPetriNet { places[], transitions[], arcs[], initialMarking, finalMarking }',
    costFunction: '{ moveOnModelCostByActivity, moveOnLogCostByActivity, syncMoveCost: 0 }',
  },
  expectedOutputs: {
    traceFitness: 'number in [0, 1] per case and macro-average',
    precision: 'Escaping-edges or ETC behavioral precision in [0, 1]',
    alignmentMoves: 'Array<{ type: SYNC | LOG_ONLY | MODEL_ONLY, activity, eventId, cost }>',
  },
  honestyDisclosure:
    'Reserved architectural boundary only. V1 evaluates declarative temporal/structural constraints and does NOT claim optimal Petri-net alignment or process-tree discovery.',
});

function buildConformanceRuleResult({
  ruleId,
  name,
  domain,
  ruleOrigin,
  thresholdDescription,
  totalScoped,
  conformantCount,
  trueViolations,
  possibleViolations,
  insufficientData,
  trueViolationMoney,
  possibleViolationMoney,
}) {
  const evaluableCount = conformantCount + trueViolations.length + possibleViolations.length;
  const totalDeviations = trueViolations.length + possibleViolations.length;
  const compliancePct = evaluableCount
    ? Number((((evaluableCount - totalDeviations) / evaluableCount) * 100).toFixed(1))
    : null;

  return {
    ruleId,
    name,
    domain,
    ruleOrigin,
    thresholdDescription,
    totalScopedCount: totalScoped,
    evaluableCount,
    conformantCount,
    trueViolationCount: trueViolations.length,
    possibleViolationCount: possibleViolations.length,
    insufficientDataCount: insufficientData.length,
    compliancePct,
    trueViolationMoney: serializeMoneyBucket(trueViolationMoney),
    possibleViolationMoney: serializeMoneyBucket(possibleViolationMoney),
    deviations: [
      ...trueViolations.slice(0, 15),
      ...possibleViolations.slice(0, 10),
    ],
    insufficientDataSamples: insufficientData.slice(0, 10),
  };
}

export function evaluateDeclarativeConformanceV1(graph, options = {}) {
  const hasCustomBilling = options.billingSlaDays !== undefined && options.billingSlaDays !== null;
  const hasCustomAp = options.apApprovalSlaDays !== undefined && options.apApprovalSlaDays !== null;
  const billingSlaDays = Number(options.billingSlaDays ?? 5);
  const apApprovalSlaDays = Number(options.apApprovalSlaDays ?? 8);
  const userConfiguredRuleIds = new Set(options.userConfiguredRuleIds || []);
  const rules = [];

  // 1. P2P-CONF-01: Purchase Order Created Before Supplier Invoice Received
  {
    const supInvs = graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE);
    let conformantCount = 0;
    const trueV = [];
    const possV = [];
    const insuff = [];
    const mTrue = new Map();
    const mPoss = new Map();

    for (const inv of supInvs) {
      const poLinks = graph.getRelatedObjects(inv.objectId, RELATION_QUALIFIER.BILLS_ORDER);
      const hasPoScope = poLinks.length > 0 || Boolean(inv.attributes?.orderRef);
      if (!hasPoScope) continue;
      const evts = graph.getEventsForObject(inv.objectId);
      const poEvt = evts.find((e) => e.eventType === EVENT_TYPE.PO_CREATED.code);
      const recvEvt = evts.find((e) => e.eventType === EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code);

      if (!poEvt) {
        trueV.push({
          verdict: DEVIATION_VERDICT.TRUE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'PO reference declared on supplier invoice without a PO_CREATED event.',
        });
        addMoneyToBucket(mTrue, inv.money);
        continue;
      }
      if (!recvEvt) {
        insuff.push({
          verdict: DEVIATION_VERDICT.INSUFFICIENT_DATA,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'Missing SUPPLIER_INVOICE_RECEIVED event timestamp.',
        });
        continue;
      }
      const tPo = parseTimeMs(poEvt.eventTime);
      const tInv = parseTimeMs(recvEvt.eventTime);
      if (tPo === null || tInv === null) {
        insuff.push({
          verdict: DEVIATION_VERDICT.INSUFFICIENT_DATA,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'Unparseable timestamp on PO_CREATED or SUPPLIER_INVOICE_RECEIVED.',
        });
        continue;
      }
      if (tInv < tPo) {
        const isDateCoarse =
          poEvt.timePrecision === TIME_PRECISION.DATE_ONLY_UTC &&
          recvEvt.timePrecision === TIME_PRECISION.DATE_ONLY_UTC;
        const deltaDays = Number(((tPo - tInv) / 86400000).toFixed(1));
        if (isDateCoarse && deltaDays === 0) {
          possV.push({
            verdict: DEVIATION_VERDICT.POSSIBLE_VIOLATION,
            objectId: inv.objectId,
            externalRef: inv.externalRef,
            detail: `Same-day date precision ambiguity between PO (${poEvt.eventTime}) and invoice receipt (${recvEvt.eventTime}).`,
          });
          addMoneyToBucket(mPoss, inv.money);
        } else {
          trueV.push({
            verdict: DEVIATION_VERDICT.TRUE_VIOLATION,
            objectId: inv.objectId,
            externalRef: inv.externalRef,
            detail: `Supplier invoice (${recvEvt.eventTime}) predates PO creation (${poEvt.eventTime}) by ${deltaDays}d (retroactive PO).`,
          });
          addMoneyToBucket(mTrue, inv.money);
        }
      } else {
        conformantCount++;
      }
    }
    rules.push(
      buildConformanceRuleResult({
        ruleId: 'P2P-CONF-01',
        name: 'PO Created Before Supplier Invoice Received',
        domain: 'P2P',
        ruleOrigin: userConfiguredRuleIds.has('P2P-CONF-01')
          ? CONFORMANCE_RULE_ORIGIN.USER_SPECIFIED_CONFIG
          : CONFORMANCE_RULE_ORIGIN.DEFAULT_BEST_PRACTICE_TEMPLATE,
        thresholdDescription: 'PO_CREATED.time <= SUPPLIER_INVOICE_RECEIVED.time for PO-backed bills',
        totalScoped: conformantCount + trueV.length + possV.length + insuff.length,
        conformantCount,
        trueViolations: trueV,
        possibleViolations: possV,
        insufficientData: insuff,
        trueViolationMoney: mTrue,
        possibleViolationMoney: mPoss,
      })
    );
  }

  // 2. P2P-CONF-02: Goods Receipt Logged Before Supplier Invoice Approved (3-Way Match)
  {
    const supInvs = graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE);
    let conformantCount = 0;
    const trueV = [];
    const possV = [];
    const insuff = [];
    const mTrue = new Map();
    const mPoss = new Map();

    for (const inv of supInvs) {
      const evts = graph.getEventsForObject(inv.objectId);
      const apprEvt = evts.find((e) => e.eventType === EVENT_TYPE.INVOICE_APPROVED.code);
      if (!apprEvt) continue;
      const poLinks = graph.getRelatedObjects(inv.objectId, RELATION_QUALIFIER.BILLS_ORDER);
      const requiresGr = Boolean(inv.attributes?.deliveryRef) || poLinks.some((l) => l.object.attributes?.requiresGoodsReceipt);
      if (!requiresGr) continue;

      const grEvt = evts.find((e) => e.eventType === EVENT_TYPE.GOODS_RECEIVED.code);
      if (!grEvt) {
        insuff.push({
          verdict: DEVIATION_VERDICT.INSUFFICIENT_DATA,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'Approval recorded where GRN is expected, but GOODS_RECEIVED event is missing from log.',
        });
        continue;
      }
      const tApp = parseTimeMs(apprEvt.eventTime);
      const tGr = parseTimeMs(grEvt.eventTime);
      if (tApp === null || tGr === null) {
        insuff.push({
          verdict: DEVIATION_VERDICT.INSUFFICIENT_DATA,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'Missing timestamp on approval or goods receipt.',
        });
        continue;
      }
      if (tApp < tGr) {
        trueV.push({
          verdict: DEVIATION_VERDICT.TRUE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: `Invoice approved (${apprEvt.eventTime}) prior to Goods Receipt (${grEvt.eventTime}).`,
        });
        addMoneyToBucket(mTrue, inv.money);
      } else {
        conformantCount++;
      }
    }
    rules.push(
      buildConformanceRuleResult({
        ruleId: 'P2P-CONF-02',
        name: 'Goods Receipt Precedes AP Approval (3-Way Match Gate)',
        domain: 'P2P',
        ruleOrigin: userConfiguredRuleIds.has('P2P-CONF-02')
          ? CONFORMANCE_RULE_ORIGIN.USER_SPECIFIED_CONFIG
          : CONFORMANCE_RULE_ORIGIN.DEFAULT_BEST_PRACTICE_TEMPLATE,
        thresholdDescription: 'GOODS_RECEIVED.time <= INVOICE_APPROVED.time when delivery/GRN required',
        totalScoped: conformantCount + trueV.length + possV.length + insuff.length,
        conformantCount,
        trueViolations: trueV,
        possibleViolations: possV,
        insufficientData: insuff,
        trueViolationMoney: mTrue,
        possibleViolationMoney: mPoss,
      })
    );
  }

  // 3. P2P-CONF-03: AP Approval SLA / Early-Payment Discount Window Conformance
  {
    const supInvs = graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE);
    let conformantCount = 0;
    const trueV = [];
    const possV = [];
    const insuff = [];
    const mTrue = new Map();
    const mPoss = new Map();

    for (const inv of supInvs) {
      const evts = graph.getEventsForObject(inv.objectId);
      const recvEvt = evts.find((e) => e.eventType === EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code);
      const apprEvt = evts.find((e) => e.eventType === EVENT_TYPE.INVOICE_APPROVED.code);
      if (!recvEvt || !apprEvt) {
        insuff.push({
          verdict: DEVIATION_VERDICT.INSUFFICIENT_DATA,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'Missing SUPPLIER_INVOICE_RECEIVED or INVOICE_APPROVED timestamp.',
        });
        continue;
      }
      const tRecv = parseTimeMs(recvEvt.eventTime);
      const tAppr = parseTimeMs(apprEvt.eventTime);
      if (tRecv === null || tAppr === null || tAppr < tRecv) {
        insuff.push({
          verdict: DEVIATION_VERDICT.INSUFFICIENT_DATA,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'Approval SLA indeterminate due to invalid/negative event interval.',
        });
        continue;
      }
      const days = (tAppr - tRecv) / 86400000;
      const limit = Number(inv.attributes?.earlyDiscountDays || apApprovalSlaDays);
      if (days > limit) {
        const isHeuristicFallback = !inv.attributes?.earlyDiscountDays && !hasCustomAp;
        const target = isHeuristicFallback ? possV : trueV;
        const moneyTarget = isHeuristicFallback ? mPoss : mTrue;
        target.push({
          verdict: isHeuristicFallback ? DEVIATION_VERDICT.POSSIBLE_VIOLATION : DEVIATION_VERDICT.TRUE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: `Approval took ${days.toFixed(1)}d (threshold ${limit}d${isHeuristicFallback ? ' default SLA template' : ' contract discount window'}).`,
        });
        addMoneyToBucket(moneyTarget, inv.money);
      } else {
        conformantCount++;
      }
    }
    rules.push(
      buildConformanceRuleResult({
        ruleId: 'P2P-CONF-03',
        name: `AP Approval Within SLA / Discount Window (${apApprovalSlaDays}d default)`,
        domain: 'P2P',
        ruleOrigin: hasCustomAp
          ? CONFORMANCE_RULE_ORIGIN.USER_SPECIFIED_CONFIG
          : CONFORMANCE_RULE_ORIGIN.DEFAULT_BEST_PRACTICE_TEMPLATE,
        thresholdDescription: `INVOICE_APPROVED - SUPPLIER_INVOICE_RECEIVED <= contractual discount days or ${apApprovalSlaDays}d SLA`,
        totalScoped: conformantCount + trueV.length + possV.length + insuff.length,
        conformantCount,
        trueViolations: trueV,
        possibleViolations: possV,
        insufficientData: insuff,
        trueViolationMoney: mTrue,
        possibleViolationMoney: mPoss,
      })
    );
  }

  // 4. P2P-CONF-04: Payment Release Requires Clean Unblocked Approval Gate
  {
    const supInvs = graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE);
    let conformantCount = 0;
    const trueV = [];
    const possV = [];
    const insuff = [];
    const mTrue = new Map();
    const mPoss = new Map();

    for (const inv of supInvs) {
      const evts = graph.getEventsForObject(inv.objectId);
      const payEvt = evts.find((e) => e.eventType === EVENT_TYPE.PAYMENT_RELEASED.code);
      if (!payEvt) continue;
      const apprEvt = evts.find((e) => e.eventType === EVENT_TYPE.INVOICE_APPROVED.code);
      const blockEvt = evts.find((e) => e.eventType === EVENT_TYPE.INVOICE_BLOCKED.code);
      if (!apprEvt) {
        trueV.push({
          verdict: DEVIATION_VERDICT.TRUE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'PAYMENT_RELEASED recorded without preceding INVOICE_APPROVED milestone.',
        });
        addMoneyToBucket(mTrue, inv.money);
      } else if (blockEvt && parseTimeMs(blockEvt.eventTime) > parseTimeMs(apprEvt.eventTime) && parseTimeMs(blockEvt.eventTime) <= parseTimeMs(payEvt.eventTime)) {
        trueV.push({
          verdict: DEVIATION_VERDICT.TRUE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: `Supplier invoice blocked (${blockEvt.eventTime}) after last approval (${apprEvt.eventTime}) yet payment was released (${payEvt.eventTime}).`,
        });
        addMoneyToBucket(mTrue, inv.money);
      } else {
        conformantCount++;
      }
    }
    rules.push(
      buildConformanceRuleResult({
        ruleId: 'P2P-CONF-04',
        name: 'AP Payment Release Preceded by Unblocked Approval',
        domain: 'P2P',
        ruleOrigin: CONFORMANCE_RULE_ORIGIN.DEFAULT_BEST_PRACTICE_TEMPLATE,
        thresholdDescription: 'PAYMENT_RELEASED must be preceded by INVOICE_APPROVED and no unresolved post-approval block',
        totalScoped: conformantCount + trueV.length + possV.length + insuff.length,
        conformantCount,
        trueViolations: trueV,
        possibleViolations: possV,
        insufficientData: insuff,
        trueViolationMoney: mTrue,
        possibleViolationMoney: mPoss,
      })
    );
  }

  // 5. O2C-CONF-01: Delivery-to-Billing Lag <= SLA Days
  {
    const invoices = graph.getObjectsByType(OBJECT_TYPE.INVOICE);
    let conformantCount = 0;
    const trueV = [];
    const possV = [];
    const insuff = [];
    const mTrue = new Map();
    const mPoss = new Map();

    for (const inv of invoices) {
      const evts = graph.getEventsForObject(inv.objectId);
      const delEvt = evts.find((e) => e.eventType === EVENT_TYPE.DELIVERY_CONFIRMED.code);
      const issEvt = evts.find((e) => e.eventType === EVENT_TYPE.INVOICE_ISSUED.code);
      if (!delEvt || !issEvt) {
        insuff.push({
          verdict: DEVIATION_VERDICT.INSUFFICIENT_DATA,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: !delEvt ? 'Missing DELIVERY_CONFIRMED timestamp.' : 'Missing INVOICE_ISSUED timestamp.',
        });
        continue;
      }
      const tDel = parseTimeMs(delEvt.eventTime);
      const tIss = parseTimeMs(issEvt.eventTime);
      if (tDel === null || tIss === null) {
        insuff.push({ verdict: DEVIATION_VERDICT.INSUFFICIENT_DATA, objectId: inv.objectId, externalRef: inv.externalRef, detail: 'Unparseable delivery/issue timestamp.' });
        continue;
      }
      if (tIss < tDel) {
        possV.push({
          verdict: DEVIATION_VERDICT.POSSIBLE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: `Invoice issued (${issEvt.eventTime}) prior to recorded delivery (${delEvt.eventTime}) — check advance billing terms vs clock skew.`,
        });
        addMoneyToBucket(mPoss, inv.money);
        continue;
      }
      const lagDays = (tIss - tDel) / 86400000;
      if (lagDays > billingSlaDays) {
        const entry = {
          verdict: hasCustomBilling ? DEVIATION_VERDICT.TRUE_VIOLATION : DEVIATION_VERDICT.POSSIBLE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: `Delivery-to-billing lag ${lagDays.toFixed(1)}d exceeds ${billingSlaDays}d benchmark.`,
        };
        if (hasCustomBilling) {
          trueV.push(entry);
          addMoneyToBucket(mTrue, inv.money);
        } else {
          possV.push(entry);
          addMoneyToBucket(mPoss, inv.money);
        }
      } else {
        conformantCount++;
      }
    }
    rules.push(
      buildConformanceRuleResult({
        ruleId: 'O2C-CONF-01',
        name: `Delivery-to-Billing Cycle <= ${billingSlaDays} Days`,
        domain: 'O2C',
        ruleOrigin: hasCustomBilling
          ? CONFORMANCE_RULE_ORIGIN.USER_SPECIFIED_CONFIG
          : CONFORMANCE_RULE_ORIGIN.DEFAULT_BEST_PRACTICE_TEMPLATE,
        thresholdDescription: `INVOICE_ISSUED - DELIVERY_CONFIRMED <= ${billingSlaDays} calendar days`,
        totalScoped: conformantCount + trueV.length + possV.length + insuff.length,
        conformantCount,
        trueViolations: trueV,
        possibleViolations: possV,
        insufficientData: insuff,
        trueViolationMoney: mTrue,
        possibleViolationMoney: mPoss,
      })
    );
  }

  // 6. O2C-CONF-02: Timely Customer Settlement On or Before Due Date
  {
    const invoices = graph.getObjectsByType(OBJECT_TYPE.INVOICE);
    let conformantCount = 0;
    const trueV = [];
    const possV = [];
    const insuff = [];
    const mTrue = new Map();
    const mPoss = new Map();

    for (const inv of invoices) {
      const dueDate = inv.attributes?.dueDate;
      if (!dueDate) {
        insuff.push({
          verdict: DEVIATION_VERDICT.INSUFFICIENT_DATA,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'No contractual or derived dueDate available on customer invoice.',
        });
        continue;
      }
      const dueMs = parseTimeMs(dueDate);
      const evts = graph.getEventsForObject(inv.objectId);
      const payEvts = evts.filter((e) => e.eventType === EVENT_TYPE.PAYMENT_RECEIVED.code);
      if (!payEvts.length) {
        trueV.push({
          verdict: DEVIATION_VERDICT.TRUE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: `No settlement recorded after due date ${dueDate}.`,
        });
        addMoneyToBucket(mTrue, inv.money);
      } else {
        const latestPay = payEvts[payEvts.length - 1];
        const payMs = parseTimeMs(latestPay.eventTime);
        if (dueMs === null || payMs === null) {
          insuff.push({ verdict: DEVIATION_VERDICT.INSUFFICIENT_DATA, objectId: inv.objectId, externalRef: inv.externalRef, detail: 'Unparseable dueDate or payment timestamp.' });
          continue;
        }
        const delayDays = (payMs - dueMs) / 86400000;
        if (delayDays > 0) {
          const isPostingFallback = Boolean(latestPay.attributes?.isAccountingPostingFallback);
          const target = isPostingFallback ? possV : trueV;
          const moneyTarget = isPostingFallback ? mPoss : mTrue;
          target.push({
            verdict: isPostingFallback ? DEVIATION_VERDICT.POSSIBLE_VIOLATION : DEVIATION_VERDICT.TRUE_VIOLATION,
            objectId: inv.objectId,
            externalRef: inv.externalRef,
            detail: `Settled ${delayDays.toFixed(0)}d late (due ${dueDate}, ${isPostingFallback ? 'accounting posting fallback' : 'payment clock'} ${latestPay.eventTime}).`,
          });
          addMoneyToBucket(moneyTarget, inv.money);
        } else {
          conformantCount++;
        }
      }
    }
    rules.push(
      buildConformanceRuleResult({
        ruleId: 'O2C-CONF-02',
        name: 'Customer Collection Settled On or Before Due Date',
        domain: 'O2C',
        ruleOrigin: CONFORMANCE_RULE_ORIGIN.DEFAULT_BEST_PRACTICE_TEMPLATE,
        thresholdDescription: 'PAYMENT_RECEIVED.time <= invoice dueDate',
        totalScoped: conformantCount + trueV.length + possV.length + insuff.length,
        conformantCount,
        trueViolations: trueV,
        possibleViolations: possV,
        insufficientData: insuff,
        trueViolationMoney: mTrue,
        possibleViolationMoney: mPoss,
      })
    );
  }

  // 7. O2C-CONF-03: Ley 3/2004 Clock Discipline (Distinct Supply/Acceptance Date & Bank Value Date)
  {
    const invoices = graph.getObjectsByType(OBJECT_TYPE.INVOICE);
    let conformantCount = 0;
    const trueV = [];
    const possV = [];
    const insuff = [];
    const mTrue = new Map();
    const mPoss = new Map();

    for (const inv of invoices) {
      const evts = graph.getEventsForObject(inv.objectId);
      const delEvt = evts.find(
        (e) => e.eventType === EVENT_TYPE.DELIVERY_CONFIRMED.code || e.eventType === EVENT_TYPE.CUSTOMER_ACCEPTANCE.code
      );
      const payEvts = evts.filter((e) => e.eventType === EVENT_TYPE.PAYMENT_RECEIVED.code);
      if (!delEvt) {
        trueV.push({
          verdict: DEVIATION_VERDICT.TRUE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'Missing DELIVERY_CONFIRMED / CUSTOMER_ACCEPTANCE clock; blocks verified Ley 3/2004 Art. 4 determination.',
        });
        addMoneyToBucket(mTrue, inv.money);
        continue;
      }
      if (payEvts.some((p) => p.attributes?.isAccountingPostingFallback)) {
        possV.push({
          verdict: DEVIATION_VERDICT.POSSIBLE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: 'Payment clock relies on accounting posting date instead of explicit bank value / funds-received date.',
        });
        addMoneyToBucket(mPoss, inv.money);
        continue;
      }
      conformantCount++;
    }
    rules.push(
      buildConformanceRuleResult({
        ruleId: 'O2C-CONF-03',
        name: 'Ley 3/2004 Statutory Clock Separation (Supply Date & Bank Value Date)',
        domain: 'O2C',
        ruleOrigin: CONFORMANCE_RULE_ORIGIN.USER_SPECIFIED_CONFIG,
        thresholdDescription: 'Supply/acceptance date present AND payment dates distinguish bank value date from posting date',
        totalScoped: conformantCount + trueV.length + possV.length + insuff.length,
        conformantCount,
        trueViolations: trueV,
        possibleViolations: possV,
        insufficientData: insuff,
        trueViolationMoney: mTrue,
        possibleViolationMoney: mPoss,
      })
    );
  }

  // 8. O2C-CONF-04: Disputes / Chargebacks / Reversals Require Post-Exception Closure
  {
    const invoices = graph.getObjectsByType(OBJECT_TYPE.INVOICE);
    let conformantCount = 0;
    const trueV = [];
    const possV = [];
    const insuff = [];
    const mTrue = new Map();
    const mPoss = new Map();

    for (const inv of invoices) {
      const evts = graph.getEventsForObject(inv.objectId);
      const exIdx = evts.findIndex(
        (e) => e.eventType === EVENT_TYPE.DISPUTE_OPENED.code || e.eventType === EVENT_TYPE.PAYMENT_REVERSED.code
      );
      if (exIdx < 0) continue;
      const postEvts = evts.slice(exIdx + 1);
      const resolved = postEvts.some(
        (e) => e.eventType === EVENT_TYPE.PAYMENT_RECEIVED.code || e.eventType === EVENT_TYPE.CREDIT_NOTE_ISSUED.code
      );
      if (!resolved) {
        trueV.push({
          verdict: DEVIATION_VERDICT.TRUE_VIOLATION,
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: `Unresolved ${evts[exIdx].eventType} (${evts[exIdx].eventTime}) with no subsequent payment or credit note settlement.`,
        });
        addMoneyToBucket(mTrue, inv.money);
      } else {
        conformantCount++;
      }
    }
    rules.push(
      buildConformanceRuleResult({
        ruleId: 'O2C-CONF-04',
        name: 'Dispute & Payment Reversal Exception Resolution Gate',
        domain: 'O2C',
        ruleOrigin: CONFORMANCE_RULE_ORIGIN.DEFAULT_BEST_PRACTICE_TEMPLATE,
        thresholdDescription: 'Any DISPUTE_OPENED or PAYMENT_REVERSED is followed by replacement settlement or credit note',
        totalScoped: conformantCount + trueV.length + possV.length + insuff.length,
        conformantCount,
        trueViolations: trueV,
        possibleViolations: possV,
        insufficientData: insuff,
        trueViolationMoney: mTrue,
        possibleViolationMoney: mPoss,
      })
    );
  }

  const totalEvaluable = rules.reduce((a, r) => a + r.evaluableCount, 0);
  const totalConformant = rules.reduce((a, r) => a + r.conformantCount, 0);
  const totalTrueViolations = rules.reduce((a, r) => a + r.trueViolationCount, 0);
  const totalPossibleViolations = rules.reduce((a, r) => a + r.possibleViolationCount, 0);
  const totalInsufficientData = rules.reduce((a, r) => a + r.insufficientDataCount, 0);

  return {
    overallCompliancePct: totalEvaluable
      ? Number(((totalConformant / totalEvaluable) * 100).toFixed(1))
      : null,
    totalEvaluable,
    totalConformant,
    totalTrueViolations,
    totalPossibleViolations,
    totalInsufficientData,
    rules,
    formalAlignmentContract: FormalAlignmentExtensionContract,
    methodologyNote:
      'Conformance excludes INSUFFICIENT_DATA cases from numerator/denominator so missing records never look conformant. Only declarative temporal/structural constraints run in V1.',
  };
}
