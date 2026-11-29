// GENERATED from docs/research/data/settlement-value-sets.json on feat/sfa-v2-rules @5fb7d04 (rules workstream, accessed 2026-11-29). Do not edit by hand.
// Every entry is observed:true, authoritative:false. We found no list of these values from Amazon (docs/research/amazon-report-formats.md); the Seller Central help pages could not be read. The values are names seen in other sellers' reports.
// Single-source note: the JSON in the rules branch is the source; this module is a build artifact of it. Regenerate when that file changes.
export const VALUE_SETS = {
 "schemaKind": "observed_value_sets",
 "status": "OBSERVED, NOT AUTHORITATIVE",
 "accessedOn": "2026-11-29",
 "rule": "We found no enumeration of values for these columns on the Amazon pages we read (SP-API settlement report page and its removal notice, read 2026-11-29; Amazon repo issue 5353; Rate Card Europe PDFs). Seller Central help pages could not be read, so absence there is unknown. This list is ours and incomplete, built from names seen in other sellers' reports. A value absent from this file is UNKNOWN to us, not wrong. Unknown values must be surfaced as unclassified with the held reason, and must never be treated as evidence of an Amazon error.",
 "amazonPrimary": {
  "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement",
  "says": "Read 2026-11-29. Names the 24 columns of the settlement report; gives no value lists for transaction-type, amount-type or amount-description. Flat File V1 and XML are deprecated, removal date 2026-11-11 per Amazon changelog."
 },
 "transactionType": [
  {
   "column": "transaction-type",
   "value": "Order",
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "seen in a worked example; also named in an Amazon V1 field definition quoted by a seller at https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde"
   ]
  },
  {
   "column": "transaction-type",
   "value": "Refund",
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "worked example"
   ]
  },
  {
   "column": "transaction-type",
   "value": "other-transaction",
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    },
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "reimbursements, inbound fees, reserve lines per guide"
   ]
  },
  {
   "column": "transaction-type",
   "value": "FBAFees",
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "listed as a transaction-type in the guide's column table; the guide's own table also uses it as a prefix, so unclear"
   ]
  },
  {
   "column": "transaction-type",
   "value": "ServiceFee",
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "advertising per guide"
   ]
  },
  {
   "column": "transaction-type",
   "value": "Liquidations",
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "per guide"
   ]
  },
  {
   "column": "transaction-type",
   "value": "Order_Retrocharge",
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    },
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "unconfirmed: reported in Amazon's public GitHub issue 2345 (amzn/selling-partner-api-models), no Amazon answer"
   ]
  },
  {
   "column": "transaction-type",
   "value": "Refund_Retrocharge",
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "unconfirmed, single source"
   ]
  },
  {
   "column": "transaction-type",
   "value": "Adjustment",
   "sources": [
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "named in an Amazon V1 field definition quoted by a seller; V1 meaning; V2 use not confirmed"
   ]
  },
  {
   "column": "transaction-type",
   "value": "OtherFee",
   "sources": [
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "V1 definition only (quoted by a seller); V2 use not confirmed"
   ]
  },
  {
   "column": "transaction-type",
   "value": "MiscEvent",
   "sources": [
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "V1 definition only (quoted by a seller); V2 use not confirmed"
   ]
  },
  {
   "column": "transaction-type",
   "value": "Transfer",
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser"
    }
   ],
   "observed": true,
   "authoritative": false,
   "notes": [
    "parser README says the Order/Refund/Transfer/Liquidations list online has no citable Amazon source; do not rely on it"
   ]
  }
 ],
 "amountType": [
  {
   "column": "amount-type",
   "value": "ItemPrice",
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide"
    }
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-type",
   "value": "ItemFees",
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide"
    }
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-type",
   "value": "ItemWithheldTax",
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    }
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-type",
   "value": "Promotion",
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    }
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-type",
   "value": "Shipment-Fees",
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide"
    }
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-type",
   "value": "other-transaction",
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    }
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-type",
   "value": "FBA Inventory Reimbursement",
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained"
    }
   ],
   "observed": true,
   "authoritative": false
  }
 ],
 "amountDescription": [
  {
   "column": "amount-description",
   "value": "Additional Other Expenses",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Adjustment",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Amazon Capital Services",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Balance Adjustment",
   "amountTypesSeen": [],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "BalanceAdjustment",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Commission",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "worked example"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "referral fee",
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "COMPENSATED_CLAWBACK",
   "amountTypesSeen": [
    "FBA Inventory Reimbursement"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [
    "reimbursement taken back"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Cost of Advertising",
   "amountTypesSeen": [
    "ServiceFee?"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [
    "guide writes 'ServiceFee: Cost of Advertising'"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "CS_ERROR_ITEMS",
   "amountTypesSeen": [
    "FBA Inventory Reimbursement",
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    },
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Current Reserve Amount",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "DigitalServicesFee",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports only"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "DisposalComplete",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Failed Disbursement",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBA Inbound Placement Service Fee",
   "amountTypesSeen": [
    "FBAFees?"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [
    "guide writes 'FBAFees: <value>'; unclear if FBAFees is a transaction-type or amount-type"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBA Inventory Reimbursement - Customer Return",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBA Inventory Storage Fee",
   "amountTypesSeen": [
    "FBAFees?"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [
    "guide writes 'FBAFees: <value>'; unclear if FBAFees is a transaction-type or amount-type"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBA Long Term Storage Fee",
   "amountTypesSeen": [
    "FBAFees?"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [
    "guide writes 'FBAFees: <value>'; unclear if FBAFees is a transaction-type or amount-type"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBACustomerReturnPerOrderFee",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBACustomerReturnPerUnitFee",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBACustomerReturnWeightBasedFee",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBAInboundTransportationFee",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBAPerOrderFulfillmentFee",
   "amountTypesSeen": [
    "ItemFees",
    "Shipment-Fees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    }
   ],
   "notes": [
    "also seen under `Shipment-Fees`",
    "也出现在 `Shipment-Fees` 下",
    "也出现在 `ItemFees` 下",
    "also seen under `ItemFees`"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBAperOrderFulfillmentFee",
   "amountTypesSeen": [
    "Shipment-Fees"
   ],
   "sources": [
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBAPerUnitFulfillmentFee",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBATransportationFee",
   "amountTypesSeen": [
    "Shipment-Fees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [
    "described as MCF shipping cost"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FBAWeightBasedFee",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "FREE_REPLACEMENT_REFUND_ITEMS",
   "amountTypesSeen": [
    "FBA Inventory Reimbursement"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "GiftWrap",
   "amountTypesSeen": [
    "ItemPrice"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "GiftwrapChargeback",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "GiftWrapTax",
   "amountTypesSeen": [
    "ItemPrice"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Goodwill",
   "amountTypesSeen": [
    "ItemFees",
    "ItemPrice"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [
    "also seen under `ItemPrice`",
    "also seen under `ItemFees`",
    "也出现在 `ItemFees` 下",
    "也出现在 `ItemPrice` 下"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Inbound Transportation Fee",
   "amountTypesSeen": [
    "FBAFees?"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [
    "guide writes 'FBAFees: <value>'; unclear if FBAFees is a transaction-type or amount-type"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "INCORRECT_FEES_ITEMS",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "INCORRECT_FEES_NON_ITEMIZED",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "LightningDealFee Special",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Liquidations",
   "amountTypesSeen": [],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [
    "guide lists as a line type"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "LowInventoryLevelFee",
   "amountTypesSeen": [],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "parser sample only"
    }
   ],
   "notes": [
    "appears in the parser's own sample file; no Amazon or community definition found"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Manual Processing Fee",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Manual Processing Fee Reimbursement",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "MarketplaceFacilitatorTax-Principal",
   "amountTypesSeen": [
    "ItemWithheldTax"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "worked example"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "MarketplaceFacilitatorVAT-Principal",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports only"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "MarketplaceFacilitatorVAT-Shipping",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports only"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Merchant Bad Debt",
   "amountTypesSeen": [],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "MISSING_FROM_INBOUND",
   "amountTypesSeen": [
    "FBA Inventory Reimbursement",
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    },
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "MISSING_FROM_INBOUND_CLAWBACK",
   "amountTypesSeen": [
    "FBA Inventory Reimbursement"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Multi-Channel Fulfillment Brand-Neutral Box Fee",
   "amountTypesSeen": [
    "Shipment-Fees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "MULTICHANNEL_ORDER_DAMAGED",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "MULTICHANNEL_ORDER_LATE",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "MULTICHANNEL_ORDER_LOST",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "NonSubscriptionFeeAdj",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Order_Retrocharge",
   "amountTypesSeen": [],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [
    "unconfirmed by Amazon (see GitHub parser README, issue 2345 on amzn/selling-partner-api-models)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Previous Reserve Amount Balance",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Principal",
   "amountTypesSeen": [
    "ItemPrice"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "worked example in guide dated 2026-10-03"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Refund Reimbursal",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Refund_Retrocharge",
   "amountTypesSeen": [],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [
    "unconfirmed by Amazon"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "RefundCommission",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "worked example"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "refund administration fee (guide states 20% of referral fee, max $5; not verified here)",
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Removal Order Disposal / Return Fee",
   "amountTypesSeen": [
    "FBAFees?"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [
    "guide writes 'FBAFees: <value>'; unclear if FBAFees is a transaction-type or amount-type"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "REMOVAL_ORDER_DAMAGED",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "RemovalComplete",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "RestockingFee",
   "amountTypesSeen": [
    "ItemFees",
    "ItemPrice"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [
    "also seen under `ItemPrice`",
    "also seen under `ItemFees`",
    "也出现在 `ItemFees` 下",
    "也出现在 `ItemPrice` 下"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "ReturnShipping",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "REVERSAL_REIMBURSEMENT",
   "amountTypesSeen": [
    "FBA Inventory Reimbursement",
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    },
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "SalesTaxServiceFee",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Shipping",
   "amountTypesSeen": [
    "ItemPrice",
    "Promotion",
    "Shipment-Fees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "also seen under `Shipment-Fees` `Promotion`",
    "也出现在 `Shipment-Fees` `Promotion` 下",
    "也出现在 `ItemPrice` `Promotion` 下",
    "也出现在 `ItemPrice` `Shipment-Fees` 下",
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)",
    "also seen under `ItemPrice` `Shipment-Fees`",
    "also seen under `ItemPrice` `Promotion`"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Shipping label purchase",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "ShippingChargeback",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "ShippingHB",
   "amountTypesSeen": [
    "ItemFees",
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "also seen under `other-transaction`",
    "也出现在 `other-transaction` 下",
    "也出现在 `ItemFees` 下",
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)",
    "also seen under `ItemFees`"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "ShippingServices",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "ShippingServicesRefund",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "ShippingTax",
   "amountTypesSeen": [
    "ItemPrice"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Storage Fee",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "StorageRenewalBilling",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Subscription Fee",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "Tax",
   "amountTypesSeen": [
    "ItemPrice",
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde",
     "evidence": "seller report export"
    }
   ],
   "notes": [
    "also seen under `other-transaction`",
    "也出现在 `other-transaction` 下",
    "也出现在 `ItemPrice` 下",
    "seller-posted list copied from own EU Flat File V2 export (2024-11-11)",
    "also seen under `ItemPrice`"
   ],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "TransactionTotalAmount",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "VariableClosingFee",
   "amountTypesSeen": [
    "ItemFees"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "seen in real reports and third-party docs"
    },
    {
     "url": "https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide",
     "evidence": "definition list in help article; text reads as copied from Amazon V1 field docs but is unattributed"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "WAREHOUSE_DAMAGE",
   "amountTypesSeen": [
    "FBA Inventory Reimbursement",
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    },
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "WAREHOUSE_DAMAGE_EXCEPTION",
   "amountTypesSeen": [
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  },
  {
   "column": "amount-description",
   "value": "WAREHOUSE_LOST",
   "amountTypesSeen": [
    "FBA Inventory Reimbursement",
    "other-transaction"
   ],
   "sources": [
    {
     "url": "https://www.myprofit.co/guides/amazon-settlement-report-explained",
     "evidence": "listed in guide table"
    },
    {
     "url": "https://github.com/xieyi138-star/amazon-settlement-parser",
     "evidence": "third-party documentation only"
    }
   ],
   "notes": [],
   "observed": true,
   "authoritative": false
  }
 ]
};
