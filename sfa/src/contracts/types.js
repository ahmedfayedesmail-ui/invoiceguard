// JSDoc typedefs for the module contracts. See docs/ARCHITECTURE-V2.md section 2. No runtime code.
/** @typedef {{source:'settlement'|'fee_preview'|'declared'|'rulepack', file:number, fileName?:string, line:number}} Ref  file is 0-based, line is 1-based physical line */
/** @typedef {{code:string, text:string}} Reason */
/** @typedef {{id:string, rule:string, kind:string, sku:string|null, firstDay:string|null, currency:string|null, money:number|null, extraMoney?:number, units:number|null, title:string, formula:string, assumptions:string[], refs:Ref[], refsTotal:number, refsTruncated:boolean, confidence:string, doesNotProve:string, claimable:boolean, claimState?:string, reasons?:Reason[], evidenceClass?:string}} Finding */
/** @typedef {{rule:string, sku?:string, reason:string}} Unchecked */
/** @typedef {{schemaVersion?:number, ok:boolean, reliable?:boolean, completenessChecked?:boolean, dataQuality?:string[], findings:Finding[], explained:object[], unchecked:Unchecked[], health:object, totalsByCurrency?:Record<string,number>, totals?:object, totalsNote?:string, error?:string, message?:string}} AuditReport */
export {};
