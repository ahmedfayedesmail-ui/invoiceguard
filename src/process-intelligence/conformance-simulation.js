// InvoiceGuard Process Intelligence — Declarative Conformance & Bottleneck What-If Simulator
// Evaluates domain-specific O2C & P2P compliance patterns and provides deterministic simulation projections
// explicitly separated from realized operational value.

import { EVENT_TYPE, OBJECT_TYPE, RELATION_QUALIFIER } from '../domain/canonical-model.js';
import { formatMinorToDecimal, normalizeCurrency } from '../platform/contracts.js';
import { parseTimeMs } from './discovery.js';

function addMoney(map, money) {
  if (!money || !money.currency) return;
  const val = money.grossMinor ?? money.netMinor;
  if (val === null || val === undefined) return;
  const c = normalizeCurrency(money.currency);
  map.set(c, (map.get(c) ?? 0n) + BigInt(val));
}

function serializeMoney(map) {
  const out = [];
  for (const [currency, minor] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push({
      currency,
      amountMinor: minor.toString(),
      formatted: `${formatMinorToDecimal(minor, currency)} ${currency}`,
    });
  }
  return out;
}

export function checkDeclarativeConformance(graph, options = {}) {
  const billingSlaDays = Number(options.billingSlaDays ?? 5);
  const apApprovalSlaDays = Number(options.apApprovalSlaDays ?? 8);
  const rulesEvaluated = [];

  // P2P-CONF-01: Purchase Order created before Supplier Invoice received
  {
    const supplierInvs = graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE);
    let checked = 0;
    const violations = [];
    const moneyMap = new Map();
    for (const inv of supplierInvs) {
      const poLinks = graph.getRelatedObjects(inv.objectId, RELATION_QUALIFIER.BILLS_ORDER);
      if (!poLinks.length && !inv.attributes?.orderRef) continue;
      checked++;
      const invEvts = graph.getEventsForObject(inv.objectId);
      const poEvt = invEvts.find((e) => e.eventType === EVENT_TYPE.PO_CREATED.code);
      const invRecv = invEvts.find((e) => e.eventType === EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code);
      if (!poEvt) {
        violations.push({ objectId: inv.objectId, externalRef: inv.externalRef, detail: 'PO reference present without PO_CREATED timestamp.' });
        addMoney(moneyMap, inv.money);
      } else if (invRecv && parseTimeMs(invRecv.eventTime) < parseTimeMs(poEvt.eventTime)) {
        violations.push({
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: `Supplier invoice (${invRecv.eventTime}) predates PO creation (${poEvt.eventTime}) — retroactive/maverick PO.`,
        });
        addMoney(moneyMap, inv.money);
      }
    }
    rulesEvaluated.push(buildRuleResult('P2P-CONF-01', 'PO Created Before Supplier Invoice Received', 'P2P', checked, violations, moneyMap));
  }

  // P2P-CONF-02: Goods Receipt Logged Before Supplier Invoice Approved (3-way match gate)
  {
    const supplierInvs = graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE);
    let checked = 0;
    const violations = [];
    const moneyMap = new Map();
    for (const inv of supplierInvs) {
      const events = graph.getEventsForObject(inv.objectId);
      const appEvt = events.find((e) => e.eventType === EVENT_TYPE.INVOICE_APPROVED.code);
      if (!appEvt) continue;
      const poLinks = graph.getRelatedObjects(inv.objectId, RELATION_QUALIFIER.BILLS_ORDER);
      const requiresGr =
        Boolean(inv.attributes?.deliveryRef) ||
        poLinks.some((l) => l.object.attributes?.requiresGoodsReceipt);
      if (!requiresGr) continue;
      checked++;
      const grEvt = events.find((e) => e.eventType === EVENT_TYPE.GOODS_RECEIVED.code);
      if (!grEvt) {
        violations.push({ objectId: inv.objectId, externalRef: inv.externalRef, detail: 'Approved without recorded Goods Receipt.' });
        addMoney(moneyMap, inv.money);
      } else if (parseTimeMs(appEvt.eventTime) < parseTimeMs(grEvt.eventTime)) {
        violations.push({
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: `Approved (${appEvt.eventTime}) before Goods Receipt (${grEvt.eventTime}).`,
        });
        addMoney(moneyMap, inv.money);
      }
    }
    rulesEvaluated.push(buildRuleResult('P2P-CONF-02', 'Goods Receipt Precedes AP Invoice Approval (3-Way Match)', 'P2P', checked, violations, moneyMap));
  }

  // P2P-CONF-03: AP Approval SLA / Early-Payment Discount Window Conformance
  {
    const supplierInvs = graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE);
    let checked = 0;
    const violations = [];
    const moneyMap = new Map();
    for (const inv of supplierInvs) {
      const events = graph.getEventsForObject(inv.objectId);
      const recv = events.find((e) => e.eventType === EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code);
      const app = events.find((e) => e.eventType === EVENT_TYPE.INVOICE_APPROVED.code);
      if (!recv || !app) continue;
      checked++;
      const sla = inv.attributes?.earlyDiscountDays || apApprovalSlaDays;
      const days = (parseTimeMs(app.eventTime) - parseTimeMs(recv.eventTime)) / 86400000;
      if (days > sla) {
        violations.push({
          objectId: inv.objectId,
          externalRef: inv.externalRef,
          detail: `Approval took ${days.toFixed(1)} days (limit ${sla} days).`,
        });
        addMoney(moneyMap, inv.money);
      }
    }
    rulesEvaluated.push(buildRuleResult('P2P-CONF-03', `Supplier Invoice Approved Within ${apApprovalSlaDays}-Day SLA / Discount Window`, 'P2P', checked, violations, moneyMap));
  }

  // O2C-CONF-01: Delivery to Customer Invoice Issue <= 5-day Billing Lag SLA
  {
    const deliveries = graph.getObjectsByType(OBJECT_TYPE.DELIVERY);
    let checked = 0;
    const violations = [];
    const moneyMap = new Map();
    for (const del of deliveries) {
      const delEvt = graph.getEventsForObject(del.objectId).find((e) => e.eventType === EVENT_TYPE.DELIVERY_CONFIRMED.code);
      if (!delEvt) continue;
      checked++;
      const invRels = graph.getRelatedObjects(del.objectId, RELATION_QUALIFIER.BILLS_DELIVERY);
      if (!invRels.length) {
        violations.push({ objectId: del.objectId, externalRef: del.externalRef, detail: `Delivered (${delEvt.eventTime}) with no correlated Customer Invoice.` });
        addMoney(moneyMap, del.money);
        continue;
      }
      for (const ir of invRels) {
        const invEvt = graph.getEventsForObject(ir.object.objectId).find((e) => e.eventType === EVENT_TYPE.INVOICE_ISSUED.code);
        if (invEvt) {
          const lagDays = (parseTimeMs(invEvt.eventTime) - parseTimeMs(delEvt.eventTime)) / 86400000;
          if (lagDays > billingSlaDays) {
            violations.push({
              objectId: ir.object.objectId,
              externalRef: ir.object.externalRef,
              detail: `Invoiced ${lagDays.toFixed(1)} days after delivery (SLA ${billingSlaDays} days).`,
            });
            addMoney(moneyMap, ir.object.money ?? del.money);
          }
        }
      }
    }
    rulesEvaluated.push(buildRuleResult('O2C-CONF-01', `Delivery-to-Billing Lag <= ${billingSlaDays} Days`, 'O2C', checked, violations, moneyMap));
  }

  // O2C-CONF-02: Timely Customer Collection on or before Due Date
  {
    const invoices = graph.getObjectsByType(OBJECT_TYPE.INVOICE);
    let checked = 0;
    const violations = [];
    const moneyMap = new Map();
    for (const inv of invoices) {
      const dueDate = inv.attributes?.dueDate;
      if (!dueDate) continue;
      checked++;
      const dueMs = parseTimeMs(dueDate);
      const events = graph.getEventsForObject(inv.objectId);
      const payEvts = events.filter((e) => e.eventType === EVENT_TYPE.PAYMENT_RECEIVED.code);
      if (!payEvts.length) {
        violations.push({ objectId: inv.objectId, externalRef: inv.externalRef, detail: `Unpaid after due date ${dueDate}.` });
        addMoney(moneyMap, inv.money);
      } else {
        const latestPay = payEvts[payEvts.length - 1];
        const delayDays = (parseTimeMs(latestPay.eventTime) - dueMs) / 86400000;
        if (delayDays > 0) {
          violations.push({
            objectId: inv.objectId,
            externalRef: inv.externalRef,
            detail: `Paid ${delayDays.toFixed(0)} days late (due ${dueDate}, value date ${latestPay.eventTime}).`,
          });
          addMoney(moneyMap, inv.money);
        }
      }
    }
    rulesEvaluated.push(buildRuleResult('O2C-CONF-02', 'Customer Payment Received On or Before Due Date', 'O2C', checked, violations, moneyMap));
  }

  const totalChecked = rulesEvaluated.reduce((a, r) => a + r.checkedCount, 0);
  const totalViolations = rulesEvaluated.reduce((a, r) => a + r.violationCount, 0);

  return {
    overallConformancePct: totalChecked ? Number((((totalChecked - totalViolations) / totalChecked) * 100).toFixed(1)) : 100,
    totalChecked,
    totalViolations,
    rules: rulesEvaluated,
  };
}

function buildRuleResult(ruleId, name, domain, checkedCount, violations, moneyMap) {
  const compliancePct = checkedCount ? Number((((checkedCount - violations.length) / checkedCount) * 100).toFixed(1)) : 100;
  return {
    ruleId,
    name,
    domain,
    checkedCount,
    violationCount: violations.length,
    compliancePct,
    affectedMoney: serializeMoney(moneyMap),
    violations: violations.slice(0, 20),
  };
}

/**
 * Deterministic bottleneck & cycle-time what-if simulator.
 * Explicitly returns SIMULATED_WHAT_IF_PROJECTION so projections are never mistaken for observed outcomes.
 */
export function simulateProcessIntervention({
  bottlenecks = [],
  findings = [],
  targetEdgeKey = null,
  reductionPct = 50,
  hourlyLaborRateMinor = 4500n,
  currency = 'EUR',
}) {
  const pct = Math.max(0, Math.min(95, Number(reductionPct)));
  const b = targetEdgeKey
    ? bottlenecks.find((x) => x.edgeKey === targetEdgeKey) || bottlenecks[0]
    : bottlenecks[0];

  const savedWaitHours = b ? Number(((b.totalWaitHours * pct) / 100).toFixed(2)) : 0;
  const savedLaborHours = b && b.isReworkTransition ? Number(((b.transitionCount * 0.5 * pct) / 100).toFixed(2)) : Number((savedWaitHours * 0.02).toFixed(2));
  const laborSavingsMinor = BigInt(Math.round(savedLaborHours * 100)) * BigInt(hourlyLaborRateMinor) / 100n;

  // Estimate rescued early-payment discounts or billing-lag cash acceleration in matching currency
  const discountFindings = findings.filter(
    (f) => f.findingType === 'AP_MISSED_EARLY_DISCOUNT_BOTTLENECK' && f.currency === currency
  );
  const rescueableMinor =
    (discountFindings.reduce((acc, f) => acc + BigInt(f.amountMinor), 0n) * BigInt(Math.round(pct))) / 100n;

  return {
    projectionType: 'SIMULATED_WHAT_IF_PROJECTION',
    isVerifiedOutcome: false,
    targetBottleneck: b ? `${b.fromLabel} -> ${b.toLabel}` : 'NONE',
    reductionPct: pct,
    projectedWaitHoursSaved: savedWaitHours,
    projectedStaffHoursSaved: savedLaborHours,
    projectedLaborCostSavedFormatted: `${formatMinorToDecimal(laborSavingsMinor, currency)} ${currency}`,
    projectedRescueableCashFormatted: `${formatMinorToDecimal(rescueableMinor, currency)} ${currency}`,
    caveat: 'What-if counterfactual assumes proportional cycle reduction without downstream capacity bottlenecks.',
  };
}
