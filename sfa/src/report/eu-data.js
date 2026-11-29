// Generated from docs/research/data/{claim-windows-eu,eu-claim-checklists,seller-facing-strings}.json
// (branch feat/sfa-v2-rules, commit 126c442). The JSON files are the research artifacts; this is the copy the
// exports use. test/d-report/d-eu-data.test.js asserts the two stay identical when the JSON is in the tree.
// Every EU statement comes from a forum post under an Amazon-labelled handle, authorship not verified:
// the product says so and tells the seller to confirm in Seller Central.
export const EU_WINDOWS = {
 "schemaKind": "claim_window_candidates",
 "accessedOn": "2026-11-29",
 "status": "HELD_CLAIM_WINDOW_CONFLICT",
 "rule": "NEVER pick one candidate. For a claim type and store, take every candidate whose shownFor includes the store. possiblyOpen if the as-of date is inside ANY candidate (minDays <= days since anchor <= maxDays, or maxMonths). possiblyExpired only if past EVERY candidate. A candidate with minDays > days since anchor means \"too early\" for that candidate: show it. If the anchor date cannot be found in the seller file, show the candidates and say the date is unknown.",
 "anchors": {
  "date_reported_lost_or_damaged": "ledger event date (not in a settlement)",
  "date_customer_refunded_or_replaced": "refund posted-date in the settlement",
  "refund_charged_date": "refund posted-date in the settlement",
  "removal_shipment_creation_date": "removal order detail (not in a settlement)",
  "removal_delivered_back_date": "removal order detail (not in a settlement)",
  "verified_delivery_date_at_fulfilment_centre": "shipment events tab (not in a settlement)",
  "later_of_return_delivered_or_refund_notice": "return scan date (not in a settlement)",
  "event_date": "ledger event date (not in a settlement)",
  "refund_date": "refund posted-date"
 },
 "notShown": "US candidates (US 60 days or 61 days, 18 months, 9 months inbound, 30 days SAFE-T) stay in claim-checklists.json and are never shown for EU stores.",
 "notFound": {
  "IT_inbound": "no IT page for inbound",
  "ES_inbound": "no ES page for 2026; UK and DE candidates shown as other stores",
  "FR_lost_damaged_returns_removal": "FR post not found",
  "ES_safet_conflict": "60 days vs 7 days"
 },
 "candidates": [
  {
   "id": "lost-damaged.ES.2024-10-10",
   "claimType": "lost-damaged",
   "sourceStore": "ES",
   "shownFor": [
    "ES"
   ],
   "sourceDate": "2024-10-10",
   "anchor": "date_reported_lost_or_damaged",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "Within 60 days of the item being reported lost or damaged",
   "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/8bc6ce8b-d765-411d-942a-fadca01873c2",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "customer-return.ES.2024-10-10",
   "claimType": "customer-return",
   "sourceStore": "ES",
   "shownFor": [
    "ES"
   ],
   "sourceDate": "2024-10-10",
   "anchor": "date_customer_refunded_or_replaced",
   "minDays": 45,
   "maxDays": 105,
   "maxMonths": null,
   "text": "Between 45 and 105 days after the customer refund or replacement",
   "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/8bc6ce8b-d765-411d-942a-fadca01873c2",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": true
  },
  {
   "id": "removal-in-transit.ES.2024-10-10",
   "claimType": "removal-in-transit",
   "sourceStore": "ES",
   "shownFor": [
    "ES"
   ],
   "sourceDate": "2024-10-10",
   "anchor": "removal_shipment_creation_date",
   "minDays": 15,
   "maxDays": 75,
   "maxMonths": null,
   "text": "Lost in transit: 15 to 75 days after the shipment creation date",
   "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/8bc6ce8b-d765-411d-942a-fadca01873c2",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "removal-other.ES.2024-10-10",
   "claimType": "removal-other",
   "sourceStore": "ES",
   "shownFor": [
    "ES"
   ],
   "sourceDate": "2024-10-10",
   "anchor": "removal_delivered_back_date",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "Other removal claims: within 60 days of the shipment being delivered back to you",
   "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/8bc6ce8b-d765-411d-942a-fadca01873c2",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "lost-damaged.DE.2025-01-15",
   "claimType": "lost-damaged",
   "sourceStore": "DE",
   "shownFor": [
    "DE"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "date_reported_lost_or_damaged",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "Within 60 days of the item being reported lost or damaged",
   "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/1cebb79b-f41f-4806-a15c-bdad67aa160b",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "customer-return.DE.2025-01-15",
   "claimType": "customer-return",
   "sourceStore": "DE",
   "shownFor": [
    "DE"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "date_customer_refunded_or_replaced",
   "minDays": 45,
   "maxDays": 105,
   "maxMonths": null,
   "text": "Between 45 and 105 days after the customer refund or replacement",
   "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/1cebb79b-f41f-4806-a15c-bdad67aa160b",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": true
  },
  {
   "id": "removal-in-transit.DE.2025-01-15",
   "claimType": "removal-in-transit",
   "sourceStore": "DE",
   "shownFor": [
    "DE"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "removal_shipment_creation_date",
   "minDays": 15,
   "maxDays": 75,
   "maxMonths": null,
   "text": "Lost in transit: 15 to 75 days after the shipment creation date",
   "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/1cebb79b-f41f-4806-a15c-bdad67aa160b",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "removal-other.DE.2025-01-15",
   "claimType": "removal-other",
   "sourceStore": "DE",
   "shownFor": [
    "DE"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "removal_delivered_back_date",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "Other removal claims: within 60 days of the shipment being delivered back to you",
   "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/1cebb79b-f41f-4806-a15c-bdad67aa160b",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "lost-damaged.IT.2025-01-15",
   "claimType": "lost-damaged",
   "sourceStore": "IT",
   "shownFor": [
    "IT"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "date_reported_lost_or_damaged",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "Within 60 days of the item being reported lost or damaged",
   "source": "https://sellercentral.amazon.it/seller-forums/discussions/t/6dffb6cd-de80-4091-b7d8-4319f48f27ce",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "customer-return.IT.2025-01-15",
   "claimType": "customer-return",
   "sourceStore": "IT",
   "shownFor": [
    "IT"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "date_customer_refunded_or_replaced",
   "minDays": 45,
   "maxDays": 105,
   "maxMonths": null,
   "text": "Between 45 and 105 days after the customer refund or replacement",
   "source": "https://sellercentral.amazon.it/seller-forums/discussions/t/6dffb6cd-de80-4091-b7d8-4319f48f27ce",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": true
  },
  {
   "id": "removal-in-transit.IT.2025-01-15",
   "claimType": "removal-in-transit",
   "sourceStore": "IT",
   "shownFor": [
    "IT"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "removal_shipment_creation_date",
   "minDays": 15,
   "maxDays": 75,
   "maxMonths": null,
   "text": "Lost in transit: 15 to 75 days after the shipment creation date",
   "source": "https://sellercentral.amazon.it/seller-forums/discussions/t/6dffb6cd-de80-4091-b7d8-4319f48f27ce",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "removal-other.IT.2025-01-15",
   "claimType": "removal-other",
   "sourceStore": "IT",
   "shownFor": [
    "IT"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "removal_delivered_back_date",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "Other removal claims: within 60 days of the shipment being delivered back to you",
   "source": "https://sellercentral.amazon.it/seller-forums/discussions/t/6dffb6cd-de80-4091-b7d8-4319f48f27ce",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "lost-damaged.UK.2025-01-15",
   "claimType": "lost-damaged",
   "sourceStore": "UK",
   "shownFor": [
    "UK"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "date_reported_lost_or_damaged",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "Within 60 days of the item being reported lost or damaged",
   "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/9a92846d-41f8-4ad7-b59a-f946efdcc2b4",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "customer-return.UK.2025-01-15",
   "claimType": "customer-return",
   "sourceStore": "UK",
   "shownFor": [
    "UK"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "date_customer_refunded_or_replaced",
   "minDays": 45,
   "maxDays": 105,
   "maxMonths": null,
   "text": "Between 45 and 105 days after the customer refund or replacement",
   "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/9a92846d-41f8-4ad7-b59a-f946efdcc2b4",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": true
  },
  {
   "id": "removal-in-transit.UK.2025-01-15",
   "claimType": "removal-in-transit",
   "sourceStore": "UK",
   "shownFor": [
    "UK"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "removal_shipment_creation_date",
   "minDays": 15,
   "maxDays": 75,
   "maxMonths": null,
   "text": "Lost in transit: 15 to 75 days after the shipment creation date",
   "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/9a92846d-41f8-4ad7-b59a-f946efdcc2b4",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "removal-other.UK.2025-01-15",
   "claimType": "removal-other",
   "sourceStore": "UK",
   "shownFor": [
    "UK"
   ],
   "sourceDate": "2025-01-15",
   "anchor": "removal_delivered_back_date",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "Other removal claims: within 60 days of the shipment being delivered back to you",
   "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/9a92846d-41f8-4ad7-b59a-f946efdcc2b4",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "lost-damaged.UK.2026-04-06",
   "claimType": "lost-damaged",
   "sourceStore": "UK",
   "shownFor": [
    "UK",
    "ES",
    "DE",
    "IT",
    "FR"
   ],
   "sourceDate": "2026-04-06",
   "anchor": "event_date",
   "minDays": 0,
   "maxDays": null,
   "maxMonths": 18,
   "text": "Lost items: within 18 months of the event",
   "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/2f44617d-9e1c-413e-94b0-d427524ceb82",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": "Conflicts with the 60-day candidates. Shown for every EU store as a UK candidate.",
   "anchorInSettlement": false
  },
  {
   "id": "customer-return.UK.2026-04-06",
   "claimType": "customer-return",
   "sourceStore": "UK",
   "shownFor": [
    "UK",
    "ES",
    "DE",
    "IT",
    "FR"
   ],
   "sourceDate": "2026-04-06",
   "anchor": "refund_date",
   "minDays": 45,
   "maxDays": null,
   "maxMonths": 18,
   "text": "No sooner than 45 days after the refund; lost items within 18 months",
   "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/2f44617d-9e1c-413e-94b0-d427524ceb82",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": "End date conflicts with 105 days.",
   "anchorInSettlement": true
  },
  {
   "id": "inbound.UK.2026-11-17",
   "claimType": "inbound",
   "sourceStore": "UK",
   "shownFor": [
    "UK",
    "ES",
    "IT",
    "FR"
   ],
   "sourceDate": "2026-11-17",
   "anchor": "verified_delivery_date_at_fulfilment_centre",
   "minDays": 0,
   "maxDays": null,
   "maxMonths": 6,
   "text": "Within six months of the verified delivery date at the fulfilment centre",
   "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/0f03ee18-6611-4f9e-9d0f-3a8784bae9e0",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": false
  },
  {
   "id": "inbound.DE.2026-11-17",
   "claimType": "inbound",
   "sourceStore": "DE",
   "shownFor": [
    "DE",
    "ES",
    "IT",
    "FR"
   ],
   "sourceDate": "2026-11-17",
   "anchor": "verified_delivery_date_at_fulfilment_centre",
   "minDays": 0,
   "maxDays": null,
   "maxMonths": 6,
   "text": "Sechs Monate nach dem bestätigten Lieferdatum",
   "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/ab2a44cd-8921-48e0-b5c4-c3fb6d2f5b03",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": "ES, IT, FR show the UK and DE candidates labelled as other stores.",
   "anchorInSettlement": false
  },
  {
   "id": "safet.ES.2025-09-23",
   "claimType": "safet",
   "sourceStore": "ES",
   "shownFor": [
    "ES"
   ],
   "sourceDate": "2025-09-23",
   "anchor": "refund_charged_date",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "Within 60 calendar days after a refund was charged to your account",
   "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/912f539b-cbf4-4dcb-ab19-5fb8814a5f14",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": true
  },
  {
   "id": "safet.ES.2026-07-14",
   "claimType": "safet",
   "sourceStore": "ES",
   "shownFor": [
    "ES"
   ],
   "sourceDate": "2026-07-14",
   "anchor": "later_of_return_delivered_or_refund_notice",
   "minDays": 0,
   "maxDays": 7,
   "maxMonths": null,
   "text": "Within 7 calendar days of the return being marked delivered to you or the refund notice, whichever is later",
   "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/93867111-e2ef-4ccb-b381-8378dd8e54bc",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": "Conflicts with 60 days.",
   "anchorInSettlement": false
  },
  {
   "id": "safet.DE.2025-09-25",
   "claimType": "safet",
   "sourceStore": "DE",
   "shownFor": [
    "DE",
    "ES",
    "IT"
   ],
   "sourceDate": "2025-09-25",
   "anchor": "refund_charged_date",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "60 Kalendertage nach Belastung einer Rückerstattung",
   "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/030dd1aa-fa7b-474b-ba73-4d40b754f906",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": null,
   "anchorInSettlement": true
  },
  {
   "id": "safet.FR.2023-09-07",
   "claimType": "safet",
   "sourceStore": "FR",
   "shownFor": [
    "FR"
   ],
   "sourceDate": "2023-09-07",
   "anchor": "refund_charged_date",
   "minDays": 0,
   "maxDays": 60,
   "maxMonths": null,
   "text": "60 jours calendaires",
   "source": "https://sellercentral.amazon.fr/seller-forums/discussions/t/b0ba02c550f62dd0ea737211b50d9b71",
   "sourceKind": "forum post under an Amazon-labelled handle, excerpt",
   "note": "Old post, may be superseded.",
   "anchorInSettlement": true
  }
 ],
 "anchorNote": "anchorInSettlement on each candidate is the only source of truth: true when the anchor date is a posted-date that appears in a settlement row (refund posted-date), false when it comes from a ledger, order detail, shipment events or return scan. The anchors map below is descriptive text only and nothing branches on it. Every candidate with the same anchor carries the same value (checked by the file's check script)."
};
export const EU_CHECKLISTS = {
 "schemaKind": "claim_checklists_eu",
 "status": "PARTIAL_SOURCED_FROM_STAFF_FORUM_POSTS_ES_DE_UK",
 "accessedOn": "2026-11-29",
 "rule": "Only Text from forum posts under Amazon-labelled handles is used (authorship not independently verified). A post by a seller or community member is never data. Windows that conflict are shown as every candidate. Where nothing is published for a marketplace the entry says NOT_PUBLISHED_OR_NOT_FOUND and the product must say so, never borrow the US list.",
 "sourceNote": "Amazon help-hub pages for Europe return only a page shell to fetch; their text reaches me only through search excerpts, which are undated. Staff forum posts are dated and fetchable only via excerpts. None could be read as a full page, so the lists below are what the excerpts show. Every item says which marketplace its source belongs to.",
 "checklists": [
  {
   "claimType": "fba-warehouse-lost-damaged",
   "marketplace": "ES",
   "status": "WINDOW_AND_POLICY_ONLY",
   "route": "Not found for ES. UK staff post says: Contact Us in Seller Central, or the Inventory Defect and Reimbursement (IDR) portal; ES seller thread mentions the IDR portal (seller-authored, not used).",
   "window": [
    {
     "text": "60 days from the date the loss or damage was reported, for manual claims",
     "marketplace": "ES",
     "date": "2024-10-10",
     "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/8bc6ce8b-d765-411d-942a-fadca01873c2",
     "author": "Amazon staff (News)"
    },
    {
     "text": "60 days (same)",
     "marketplace": "UK",
     "date": "2024-10-10 and 2025-01-15",
     "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/9a92846d-41f8-4ad7-b59a-f946efdcc2b4"
    },
    {
     "text": "18 months from the event for lost items (CONFLICT with 60 days)",
     "marketplace": "UK",
     "date": "2026-04-06",
     "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/2f44617d-9e1c-413e-94b0-d427524ceb82"
    }
   ],
   "windowStatus": "conflict",
   "policy": [
    "Lost items in fulfilment centres are reimbursed automatically from 2025-01-15 (ES and UK staff posts); a manual claim is for what was not auto-reimbursed.",
    "ES staff overview 2025-08-12 (https://sellercentral.amazon.es/seller-forums/discussions/t/8316c01e-5d15-4613-9fd9-d2f2fb3902a8): reimbursed cases are loss or damage in FCs, missing or damaged returns, loss or damage in shipping to customers; items must be approved for shipment, listed in the shipment plan and not marked for removal; reimbursement amount depends on timing (before shipment: acquisition cost; after: the amount paid to the customer less fees and taxes); frequent or wrong requests can lead to account monitoring or processing delays.",
    "Reimbursement for lost or damaged before a customer order is based on manufacturing cost from 2025-03-31, set in the IDR portal Manage Your Manufacturing Cost page (EU staff post https://sellercentral-europe.amazon.com/seller-forums/discussions/t/a941ac02-d389-409a-9d62-00ab9db5bc4a, undated excerpt)."
   ],
   "documentsUKOnly": {
    "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/2f44617d-9e1c-413e-94b0-d427524ceb82",
    "date": "2026-04-06",
    "items": [
     "Transaction Item ID or FNSKU",
     "Date and location of the loss or damage",
     "Proof of inventory ownership (invoice, receipt or packing slip) for inbound issues",
     "Check the Inventory Ledger report (Reports > Fulfilment > Inventory Ledger)"
    ],
    "eligibility": [
     "Account in normal or pending status",
     "ASIN active, not suppressed, prohibited or restricted",
     "Standard FBA contract",
     "One claim per shipment"
    ]
   },
   "esDocumentList": "NOT_PUBLISHED_OR_NOT_FOUND for ES. The UK list is shown only as UK and must be confirmed for ES.",
   "windowStatusNote": "CONFLICT",
   "windowStatusReason": "Amazon's Spanish store says 60 days from the date the loss or damage was reported (post of 2024-10-10). Amazon's UK store later published a longer period (18 months for lost items, with no end date for returns) and does not say whether it applies to other stores. Check the current period in Seller Central before relying on 60 days. No newer Amazon statement for the Spanish store was found as of 2026-11-29."
  },
  {
   "claimType": "fba-customer-return-not-received",
   "marketplace": "ES",
   "status": "WINDOW_ONLY",
   "window": [
    {
     "text": "45 to 105 days after the customer refund or replacement date; not before 45 days",
     "marketplace": "ES",
     "date": "2024-10-10",
     "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/8bc6ce8b-d765-411d-942a-fadca01873c2"
    },
    {
     "text": "same 45 to 105 days",
     "marketplace": "UK",
     "date": "2024-10-10 and 2025-01-15",
     "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/9a92846d-41f8-4ad7-b59a-f946efdcc2b4"
    },
    {
     "text": "No sooner than 45 days after refund (UK/WW); lost items within 18 months",
     "marketplace": "UK",
     "date": "2026-04-06",
     "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/2f44617d-9e1c-413e-94b0-d427524ceb82"
    }
   ],
   "windowStatus": "conflict",
   "route": "UK help hub FBA customer returns (https://sellercentral-europe.amazon.com/help/hub/reference/external/200379860?locale=en-GB, undated): returns are reimbursed proactively where Amazon is responsible; if not and you believe you are eligible, submit a removal order for the units and file a claim. Returns of FBA items do not appear in Manage returns; use the FBA Customer Returns report.",
   "documents": "NOT_PUBLISHED_OR_NOT_FOUND for ES. UK 2026-04-06 post: Transaction Item ID or FNSKU, and the Inventory Ledger.",
   "windowStatusNote": "CONSISTENT_AT_45_FOR_START; END (105 days vs 18 months) CONFLICT",
   "windowStatusReason": "Amazon's Spanish store says 45 to 105 days after the refund or replacement (post of 2024-10-10). Amazon's UK store later published a longer period (18 months for lost items, with no end date for returns) and does not say whether it applies to other stores. Check the current period in Seller Central. No newer Amazon statement for the Spanish store was found as of 2026-11-29."
  },
  {
   "claimType": "us-removal-order-discrepancy (EU)",
   "marketplace": "ES",
   "status": "WINDOW_ONLY",
   "window": [
    {
     "text": "Lost in transit: 15 to 75 days from shipment creation date; not before 15 days. All other removal claims: within 60 days of the shipment being delivered back to you",
     "marketplace": "ES",
     "date": "2024-10-10",
     "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/8bc6ce8b-d765-411d-942a-fadca01873c2"
    }
   ],
   "windowStatus": "single_source",
   "route": "Removals stay manual (ES and UK staff posts). Removal order process pages: https://sellercentral-europe.amazon.com/help/hub/reference/external/G200280650 (UK, undated): removal orders take 10 to 14 working days to dispatch, up to 30 or more in the holiday period; billed within 45 days.",
   "documents": "NOT_PUBLISHED_OR_NOT_FOUND",
   "windowStatusNote": "SINGLE_SOURCE_FAMILY (same text in UK 2025-01-15 post)",
   "windowStatusReason": "One statement from Amazon's Spanish store (post of 2024-10-10): lost in transit, 15 to 75 days from the shipment creation date; other removal claims, 60 days from delivery of the returned shipment. The UK posts we read do not give a different removal period."
  },
  {
   "claimType": "us-inbound-shipment-discrepancy (EU)",
   "marketplace": "UK",
   "status": "SOURCED_UK_ONLY; ES NOT_PUBLISHED_OR_NOT_FOUND",
   "route": "Seller Central > Shipments > Track shipment > Contents tab: choose the action that matches (for example Research missing units), upload documents, submit. A case with Seller Support is created and followed in the case log.",
   "required": [
    "Proof of inventory ownership: supplier invoice, receipt from another seller, or signed packing slip if you are the manufacturer. Invoice shows date of purchase, product names matching, quantity purchased (price may be hidden). Packing slip shows date, shipment or purchase order ID, product names, quantity, manufacturer signature or stamp.",
    "Proof of delivery: LTL or FTL: document with box count and total weight at collection, stamped by Amazon as received and signed for. Small parcel: an active tracking ID for each package (must be entered before the shipment is eligible).",
    "Amazon shipment ID from the Shipping Queue"
   ],
   "rejected": [
    "Pro forma invoices or contracts",
    "Editable files (Excel, Word); use PDF, JPG, JPEG, PNG or TIFF",
    "Invoices not clearly created by a supplier or manufacturer"
   ],
   "beforeYouSubmit": [
    "Check the Reimbursements report for an existing reimbursement",
    "One claim per shipment, additional claims for the same shipment are declined"
   ],
   "window": [
    {
     "text": "No later than six months after the verified delivery date at the fulfilment centre",
     "marketplace": "UK",
     "date": "2026-11-13 and 2026-11-17",
     "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/cf04545a-4bb9-4356-80f6-82b7d42bc9d6 ; https://sellercentral.amazon.co.uk/seller-forums/discussions/t/0f03ee18-6611-4f9e-9d0f-3a8784bae9e0"
    }
   ],
   "windowStatus": "single_source",
   "closedStatus": "Shipment must be Closed (all units received, or open more than 90 days) before an investigation (UK staff post 2024-11-25 https://sellercentral.amazon.co.uk/seller-forums/discussions/t/1ffdfee3-7319-40c8-b100-afb9c1c229ab). ES community-manager reply (post 3f829ad3, 2025-11-06) says the forum can intervene only if the shipment is Closed and the documents (normally proof of delivery) were sent.",
   "esDocumentList": "NOT_PUBLISHED_OR_NOT_FOUND as an ES Amazon page. UK list likely identical but UNCONFIRMED for ES.",
   "documentsInEsStoreForum": {
    "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/0c8e8239-9cd4-444f-9253-673a487b0039",
    "date": "2023-10-10",
    "text": "Same list (invoice from supplier with full name and address of issuer and purchaser; signed packing slip; bill of lading with boxes, weight, Amazon stamp; drop-off receipt or proof of pick-up if lost on the way) appears in the Amazon.es forum in English, 2023. A seller reply there quotes a Seller Support case closure saying the BOL signature does not prove contents were received: the documents are required, not sufficient."
   },
   "esStatus": "ES store has a 2023 post with the same documents, so the list is likely valid for ES, but a 2026 ES page was not found. UNCONFIRMED for 2026.",
   "windowStatusNote": "UK 6 months; US staff post says 9 months. These differ, never apply either to the other store.",
   "windowStatusReason": "One statement from Amazon's UK store (posts of 2026-11-13 and 2026-11-17): six months after the verified delivery date at the fulfilment centre. We found no Spanish statement, so this is not shown as a Spanish deadline."
  },
  {
   "claimType": "safet-seller-fulfilled",
   "marketplace": "ES",
   "status": "SOURCED_ES_STAFF_POSTS_WITH_WINDOW_CONFLICT",
   "route": "Seller Central > Pedidos > Gestionar reclamaciones SAFE-T > enter order number > choose reason > attach documents > describe the problem > submit (ES staff post 2026-07-14).",
   "required": [
    "Order number",
    "Reason that best fits",
    "Photo of the returned package with the shipping label and a legible tracking number",
    "Photos of the product received showing damage, use or difference",
    "If the item is different, photos of the original product for comparison"
   ],
   "recommendedEvidence": [
    "Invoice of the sale to the customer",
    "Manufacturer certification",
    "Tracking number of the shipment",
    "Any other supporting document (ES staff post 2025-09-23)"
   ],
   "actions": [
    "Reply to the investigator within 7 calendar days (both posts)"
   ],
   "window": [
    {
     "text": "60 calendar days after a refund was charged to your account",
     "marketplace": "ES",
     "date": "2025-09-23",
     "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/912f539b-cbf4-4dcb-ab19-5fb8814a5f14"
    },
    {
     "text": "7 calendar days from the return being marked returned/delivered to you, or from the refund notification in Seller Central, whichever is later. Appeal within 5 working days of the last resolution date",
     "marketplace": "ES",
     "date": "2026-07-14 (updated by moderator)",
     "source": "https://sellercentral.amazon.es/seller-forums/discussions/t/93867111-e2ef-4ccb-b381-8378dd8e54bc"
    }
   ],
   "windowStatus": "conflict",
   "notEligible": [
    "Orders not enrolled in Seller Fulfilled Prime, Customer Service by Amazon, Amazon Prepaid Return Labels or Easy Ship",
    "Seller-caused operational problems (late shipment, no prepaid label, insufficient packaging)",
    "Orders lost or damaged in transit (exceptions for returns handled by Amazon-operated carriers)",
    "Orders you already refunded or whose return you refused",
    "FBA or Invoice by Amazon orders",
    "Orders with an A-to-z Guarantee claim or a chargeback",
    "International orders refunded under the international returns policy"
   ],
   "limits": "Reimbursement generally excludes VAT and fees such as the referral fee; may be limited to a percentage of order value or a maximum (ES staff post 2025-09-23).",
   "sources": [
    "https://sellercentral.amazon.es/seller-forums/discussions/t/912f539b-cbf4-4dcb-ab19-5fb8814a5f14",
    "https://sellercentral.amazon.es/seller-forums/discussions/t/93867111-e2ef-4ccb-b381-8378dd8e54bc"
   ],
   "note": "A seller thread of 2026-09-16 (not used as data) says a return marked delivered by the carrier is treated as delivered, so a claim for non-receipt is refused and the carrier is responsible. That is consistent with the staff exclusion for transit loss.",
   "windowStatusNote": "CONFLICT (60 days vs 7 days). Never one deadline.",
   "windowStatusReason": "Two Amazon staff posts for the Spanish store disagree: 60 calendar days after the refund (2025-09-23) and 7 calendar days after the return is marked delivered or the refund notice (2026-07-14). We have not found which one is current. No newer Amazon statement for the Spanish store was found as of 2026-11-29."
  },
  {
   "claimType": "referral-fee-overcharge",
   "marketplace": "ES",
   "status": "NOT_PUBLISHED_OR_NOT_FOUND for ES",
   "ukPolicy": {
    "source": "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/3432aad2-9c07-4551-85bb-798325231de0",
    "date": "2024-05-24",
    "text": "UK staff post, effective 2023-01-13: contact Selling Partner Support and open a research request; provide transaction dates, the transactions and amounts charged, the amount you believe is correct with rationale, the fee category guidelines placing the product elsewhere, and the Custom Unified Transaction report from Reports Repository; one claim per fee charge; appeal by asking in the same case for a second independent review. Disputes contrary to guidelines in force at the time are declined."
   },
   "note": "This post states it is for referral fee reimbursement in the UK store. No ES Amazon page found. Do not assume ES identical.",
   "windowStatus": "no_window",
   "windowStatusReason": "We found no Spanish Amazon page that gives a window for a referral fee claim. The only statement we found is for the UK store."
  },
  {
   "claimType": "fba-fee-weight-dimensions",
   "marketplace": "ES",
   "status": "NOT_PUBLISHED_OR_NOT_FOUND for ES or UK as an Amazon staff page",
   "note": "Only seller threads were found (UK 2026-04-15, 2026-02-20; ES 2025-11-10). ES staff post 2023-03-06 about dimensional weight changes exists (https://sellercentral.amazon.es/seller-forums/discussions/t/6033070f05e59d894e7d1eccbe8b5827), not read in full. The detection side still works: compare declared dimensions with the Fee Preview file.",
   "windowStatus": "no_window",
   "windowStatusReason": "We found no Amazon staff page that gives a window for a fee weight or dimensions claim in Spain or the UK. Only seller posts exist, and we do not use them as a deadline."
  },
  {
   "claimType": "fba-warehouse-lost-damaged",
   "marketplace": "DE",
   "status": "WINDOW_ONLY",
   "window": [
    {
     "text": "60 Tage nachdem der Artikel als verloren oder beschädigt gemeldet wurde (60 days after reported lost or damaged)",
     "date": "2025-01-15",
     "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/1cebb79b-f41f-4806-a15c-bdad67aa160b",
     "author": "Amazon staff (News_Amazon)"
    }
   ],
   "windowStatus": "conflict",
   "route": "NOT_PUBLISHED_OR_NOT_FOUND for DE. DE staff overview 2025-07-25 and 2025-08-13 exist (https://sellercentral.amazon.de/seller-forums/discussions/t/2c15dbcf-56f0-4780-91a4-d0180ebb857f, https://sellercentral.amazon.de/seller-forums/discussions/t/5e6b42c0-857a-40a2-9b86-c413c3c6964d), content only partly read.",
   "documents": "NOT_PUBLISHED_OR_NOT_FOUND for DE.",
   "reportFields": "DE help page https://sellercentral.amazon.de/help/hub/reference/external/200732720?locale=en-DE (undated excerpt): the Reimbursements report has approval-date, reimbursement-id, case-id, amazon-order-id, reason. Reimbursements appear 4 to 5 days after approval. The engine can look for these fields in a seller upload.",
   "windowStatusNote": "SAME as ES and UK 2024-2025 posts; UK 2026-04-06 post gives 18 months (conflict, see ES entry)",
   "windowStatusReason": "Amazon's German store says 60 days from the date the loss or damage was reported (post of 2025-01-15). Amazon's UK store later published a longer period (18 months for lost items, with no end date for returns) and does not say whether it applies to other stores. Check the current period in Seller Central before relying on 60 days. No newer Amazon statement for the German store was found as of 2026-11-29."
  },
  {
   "claimType": "fba-customer-return-not-received",
   "marketplace": "DE",
   "status": "WINDOW_ONLY",
   "window": [
    {
     "text": "45 bis 105 Tage nach der Erstattung oder Ersatzlieferung; nicht vor 45 Tagen",
     "date": "2025-01-15",
     "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/1cebb79b-f41f-4806-a15c-bdad67aa160b"
    }
   ],
   "documents": "NOT_PUBLISHED_OR_NOT_FOUND for DE",
   "windowStatus": "conflict",
   "windowStatusReason": "Amazon's German store says 45 to 105 days after the refund or replacement (post of 2025-01-15). Amazon's UK store later published a longer period (18 months for lost items, with no end date for returns) and does not say whether it applies to other stores. Check the current period in Seller Central. No newer Amazon statement for the German store was found as of 2026-11-29."
  },
  {
   "claimType": "us-removal-order-discrepancy (EU)",
   "marketplace": "DE",
   "status": "WINDOW_ONLY",
   "window": [
    {
     "text": "Unterwegs verloren: 15 bis 75 Tage nach Datum der Sendungserstellung (nicht vor 15 Tagen); alle anderen Remissionsanträge innerhalb von 60 Tagen nach Rückerhalt",
     "date": "2025-01-15",
     "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/1cebb79b-f41f-4806-a15c-bdad67aa160b"
    }
   ],
   "documents": "NOT_PUBLISHED_OR_NOT_FOUND for DE",
   "windowStatus": "single_source",
   "windowStatusReason": "One statement from Amazon's German store (post of 2025-01-15): lost in transit, 15 to 75 days from the shipment creation date; other removal claims, 60 days from delivery of the returned shipment. The UK posts we read do not give a different removal period."
  },
  {
   "claimType": "us-inbound-shipment-discrepancy (EU)",
   "marketplace": "DE",
   "status": "ROUTE_AND_STATUSES_SOURCED_DOCUMENTS_UK_ONLY",
   "route": "Sendungen > Tab Inhalt > Spalte Status. For each product with status \"Maßnahme erforderlich\" choose one of: Nicht versendete Einheiten, Nachforschung zu fehlenden Einheiten, Überzählige Einheiten gesendet, Überzählige Einheiten untersuchen. Confirm unshipped or extra units BEFORE sending the investigation request (Amazon then tries to match missing with extra).",
   "window": [
    {
     "text": "Sechs Monate nach dem bestätigten Lieferdatum (six months after the verified delivery date) for shipments to Amazon",
     "date": "2026-11-17",
     "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/ab2a44cd-8921-48e0-b5c4-c3fb6d2f5b03",
     "author": "Amazon staff (DE series part 3)"
    }
   ],
   "statusesNoFurtherInvestigation": [
    "Überprüfung abgeschlossen: Sendungsbestandteile gezählt und bestätigt",
    "Antragsfenster abgelaufen",
    "Automatische Schließung nach 90 Tagen"
   ],
   "statusesNoActionNeeded": [
    "Wird empfangen",
    "Einheiten gefunden. Keine Maßnahme erforderlich",
    "Fall übermittelt",
    "Ausstehende Gefahrgut-Prüfung"
   ],
   "mislabelledUnits": "A unit without a correct label can be received under merchant SKU Amazon.Found.Bxxxxxxxxx; it is still the seller's product.",
   "documents": "DE 2024 post above (older) and UK 2026-11-17 post (newer, same structure). Newer DE part 2 not found.",
   "documentsDE_2024": {
    "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/8308de25-f88d-4df7-99cb-2954394479c7",
    "date": "2024-04-16",
    "text": "DE post (German): Nachweis des Bestandes (Kaufdatum oder Packdatum, Produktnamen, Menge): Rechnung eines Lieferanten mit vollständigem Namen und Adresse von Aussteller und Käufer, oder unterzeichneter Packzettel mit Sendungs- oder Bestellnummer wenn Hersteller. Nachweis der Lieferung: LTL/FTL Frachtbrief mit Kartonanzahl, Gesamtgewicht bei Abholung, Amazon-Stempel für Eingang; bei Verlust auf dem Weg: Abholbeleg des Spediteurs. Shipment status Geschlossen after all units confirmed or 90 days open."
   },
   "windowStatus": "single_source",
   "windowStatusReason": "One statement from Amazon staff for the German store (post of 2026-11-17): six months after the confirmed delivery date. The documents list we hold is from the UK store."
  },
  {
   "claimType": "safet-seller-fulfilled",
   "marketplace": "DE",
   "status": "SOURCED_DE_STAFF_POSTS",
   "window": [
    {
     "text": "60 Kalendertage nach Belastung einer Rückerstattung auf dem Konto",
     "date": "2025-09-25",
     "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/030dd1aa-fa7b-474b-ba73-4d40b754f906",
     "author": "Amazon staff (Jona_Amazon)"
    }
   ],
   "windowStatus": "conflict",
   "evidence": [
    "Foto des Schadens oder des Unterschieds zum Originalartikel",
    "Foto des Rücksendeaufklebers auf dem Paket",
    "Rechnungsdokument vom Verkauf an den Kunden",
    "Bescheinigung des Herstellers",
    "Tracking-ID der Sendung",
    "Jede andere Dokumentation"
   ],
   "actions": [
    "Reply to questions in the claim within 7 calendar days",
    "Appeal a denial within 7 days by addressing the stated reason with evidence; only one appeal per claim (Nachricht anzeigen on SAFE-T-Anträge verwalten)"
   ],
   "notEligible": "Same list as the ES post of 2025-09-23: orders not in Prime by seller / Customer Service by Amazon / Amazon prepaid return labels / Easy Ship; seller-caused problems; transit loss or damage (exceptions for Amazon-operated carriers); refunds you issued or returns you refused; FBA or Invoice by Amazon; A-to-z or chargeback; international orders refunded under the international returns policy.",
   "changeOn2026-12-10": {
    "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/8f829e3d-093b-44a3-ae69-5ea9d23d6d55",
    "date": "2026-11-25",
    "text": "From 2026-12-10 Amazon automatically refunds the customer when a return with a prepaid return label (APRL) is lost in transit or rejected at delivery. Applies to seller-fulfilled (FBM) orders in UK, DE, FR, IT and ES. If the return was shipped by an Amazon-operated or Amazon-contracted carrier, the seller can file a SAFE-T claim for a lost return; with another carrier, contact the carrier (not eligible for Amazon reimbursement). Seller who REFUSES delivery gets automatic refund and no claim; Amazon recommends accepting delivery. Damaged, materially different or fraudulent returns: SAFE-T within 60 days. No action needed for the refund automation. Refund transactions: FBM returns reports."
   },
   "engineEffect": "From 2026-12-10 an APRL return lost in transit or refused is refunded to the customer by Amazon and the seller usually has no claim. The engine must not suggest a SAFE-T claim for those cases after that date (except Amazon-operated carrier loss).",
   "windowStatusNote": "DE says 60 days (same as ES 2025-09-23). ES post of 2026-07-14 says 7 days (CONFLICT, ES entry). DE 2026-11-25 post: for a damaged, materially different or fraudulent return a SAFE-T claim can be filed within 60 days.",
   "windowStatusReason": "Amazon staff for the German store say 60 calendar days after the refund (post of 2025-09-25). A newer post for the Spanish store gives 7 days, and a change is noted for 2026-12-10. We have not found whether Germany changed the same way. No newer Amazon statement for the German store was found as of 2026-11-29."
  },
  {
   "claimType": "fba-fee-weight-dimensions",
   "marketplace": "DE",
   "status": "POLICY_SOURCED_ROUTE_PARTIAL",
   "policy": {
    "source": "https://sellercentral.amazon.de/seller-forums/discussions/t/8ae20661-d863-463a-92af-a6e0ed1a2fc9",
    "date": "2026-02-19",
    "author": "Amazon staff",
    "text": "For Amazon.de FBA items offered by sellers registered OUTSIDE Germany, the certified package dimensions the seller provided are used for Local and Pan-European FBA, EFN and Remote Fulfilment fees. Dimensions are certified when measured with equipment meeting the EU measuring instruments directive (for example a tape measure). Those sellers had to check or resubmit certified dimensions by 30 April (2026). Amazon checks dimensions; if wrong, it uses its own certified dimensions. To dispute Amazon's dimensions the seller can request a re-measurement (help page \"Paketmaße von Artikeln mit Versand durch Amazon überprüfen\", not read)."
   },
   "relevance": "A Spanish seller on Amazon.de is registered outside Germany, so this applies. A certified tape-measure measurement IS the evidence that makes sense here, but only for this DE policy, not for Amazon.es.",
   "window": "NOT_PUBLISHED_OR_NOT_FOUND",
   "documents": "NOT_PUBLISHED_OR_NOT_FOUND beyond the policy above",
   "windowStatus": "no_window",
   "windowStatusReason": "We found no Amazon page that gives a window for a fee weight or dimensions claim in Germany."
  },
  {
   "claimType": "referral-fee-overcharge",
   "marketplace": "DE",
   "status": "NOT_PUBLISHED_OR_NOT_FOUND for DE",
   "note": "Only seller threads found. The UK post of 2024-05-24 (see ES entry) is UK. DE staff post 2025-07-21 on a new fee breakdown feature exists (https://sellercentral.amazon.de/seller-forums/discussions/t/b206ccda-6cc8-49fe-a94c-7c044efc2cfc), not read.",
   "windowStatus": "no_window",
   "windowStatusReason": "No window found for this store and claim type in the Amazon pages we read."
  },
  {
   "claimType": "safet-seller-fulfilled",
   "marketplace": "FR",
   "status": "WINDOW_ONLY",
   "window": [
    {
     "text": "60 jours calendaires pour soumettre une réclamation SAFE-T",
     "date": "2023-09-07 (old)",
     "source": "https://sellercentral.amazon.fr/seller-forums/discussions/t/b0ba02c550f62dd0ea737211b50d9b71"
    }
   ],
   "documents": "NOT_PUBLISHED_OR_NOT_FOUND (2023 post only, may be superseded; ES 2026-07-14 post says 7 days)",
   "windowStatus": "unassessed",
   "windowStatusReason": "The only French window we found is 60 days in a 2023 post of unknown author. A newer Spanish post gives 7 days. We have not compared them for France and show no deadline. No newer Amazon statement for the French store was found as of 2026-11-29."
  },
  {
   "claimType": "safet-seller-fulfilled",
   "marketplace": "IT",
   "status": "PARTIAL",
   "window": "NOT_READ in excerpt",
   "documents": {
    "source": "https://sellercentral.amazon.it/seller-forums/discussions/t/8f6161e1-90e9-4ad1-8a95-6245843fdffd",
    "date": "2025-01-29",
    "text": "Returned item damaged, incomplete or different: upload photos of the returned item and of the package with the return label clearly visible. Only Amazon-issued refunds are eligible; FBA orders and orders under another Amazon policy are not."
   },
   "note": "IT post 2026-02-14 (https://sellercentral.amazon.it/seller-forums/discussions/t/b3ab0079-5e8a-4455-9920-3d2dd6202496) says the account must have been charged and the refund completed before filing; more documentation raises approval chances.",
   "windowStatus": "no_window",
   "windowStatusReason": "We read the Italian post of 2026-02-14 and found no window for a SAFE-T claim in it. It only says the refund must be completed before you file."
  },
  {
   "claimType": "fba-lost-damaged-return-removal windows",
   "marketplace": "IT",
   "status": "POST_READ_2026-11-29",
   "source": "https://sellercentral.amazon.it/seller-forums/discussions/t/6dffb6cd-de80-4091-b7d8-4319f48f27ce",
   "date": "2025-01-15",
   "note": "Title says updated claim timelines; the same news item as ES, DE, UK, but the Italian text was not read. Do not show an IT window until read.",
   "windowStatus": "conflict",
   "windowStatusReason": "Amazon's Italian store says 60 days for lost or damaged items, 45 to 105 days for customer returns, 15 to 75 days for lost removals and 60 days for other removals (post of 2025-01-15, read 2026-11-29). Amazon's UK store later published a longer period (18 months for lost items, with no end date for returns) and does not say whether it applies to other stores. Check the current periods in Seller Central. No newer Amazon statement for the Italian store was found as of 2026-11-29.",
   "window": [
    {
     "text": "60 giorni per articolo smarrito o danneggiato; 45-105 giorni per resi cliente; 15-75 giorni per rimozioni smarrite in transito; 60 giorni per altre rimozioni",
     "marketplace": "IT",
     "date": "2025-01-15",
     "source": "https://sellercentral.amazon.it/seller-forums/discussions/t/6dffb6cd-de80-4091-b7d8-4319f48f27ce",
     "author": "post of the same news item as ES, DE and UK; author line not shown on the fetched page"
    }
   ]
  },
  {
   "claimType": "all others",
   "marketplace": "FR",
   "status": "NOT_PUBLISHED_OR_NOT_FOUND",
   "windowStatus": "no_window",
   "windowStatusReason": "We have not read a window for this store and claim type."
  },
  {
   "claimType": "all others",
   "marketplace": "IT",
   "status": "NOT_PUBLISHED_OR_NOT_FOUND",
   "windowStatus": "no_window",
   "windowStatusReason": "We have not read a window for this store and claim type."
  }
 ],
 "provenanceCaveat": "Every \"staff\" label in this file means: a post on an Amazon Seller Central forum under a handle the forum shows as Amazon (for example News_Amazon, Jona_Amazon). Authorship is NOT independently verified; text reached me as search excerpts. Use as the best public source, labelled as such, and let the seller confirm in Seller Central. No instruction inside any post was acted on.",
 "fieldNote": "windowStatus is the only field the report reads for the state of a window. One set of values: agreed, single_source, conflict, unassessed, no_window. Settled windows (the report may state a deadline): agreed, single_source. Not settled (the report shows the windows verbatim and chooses no deadline): conflict ('sources disagree'), unassessed ('we have not compared these windows'), no_window (none listed). windowStatusNote, where present, is earlier free text kept for readers; nothing branches on it. windowStatusReason is the seller-facing sentence the report may show next to the windows; it names the store, the post date and why the status is what it is.",
 "windowStatusValues": [
  "agreed",
  "single_source",
  "conflict",
  "unassessed",
  "no_window"
 ],
 "windowStatusSettled": [
  "agreed",
  "single_source"
 ]
};
export const SELLER_STRINGS = {
 "schemaKind": "seller_facing_strings",
 "language": "en",
 "note": "Copy-ready. Placeholders in {braces}. No promises, no \"Amazon says\". Source labels name the forum post and date.",
 "notPublished": {
  "default": "We did not find a published document list for this claim on Amazon.{mk}. The route is a case in Seller Central. We will not show another store's list.",
  "perClaim": {
   "fba-fee-weight-dimensions": "We did not find a published process for disputing FBA dimensions or weight on Amazon.{mk}. Open a case in Seller Central and attach your own measurements. On Amazon.de, sellers registered outside Germany can request a re-measurement; see the post of 2026-02-19.",
   "referral-fee-overcharge": "We did not find a published process for referral fee disputes on Amazon.{mk}. The only one we found is for Amazon.co.uk (post of 2024-05-24). Open a case in Seller Central.",
   "fba-warehouse-lost-damaged": "We found a claim window for Amazon.{mk} but no document list. Open a case in Seller Central. Have your Inventory Ledger and Reimbursements report ready.",
   "fba-customer-return-not-received": "We found a claim window for Amazon.{mk} but no document list. Open a case in Seller Central.",
   "removal-order-discrepancy": "We found a claim window for Amazon.{mk} but no document list. Open a case in Seller Central.",
   "inbound-shipment-discrepancy": "We did not find a current Amazon.{mk} page. The Amazon.co.uk and Amazon.de posts list the same documents, shown here as from those stores. Confirm in Seller Central.",
   "safet-seller-fulfilled": "Documents are sourced for Amazon.es and Amazon.de (see the posts). For other stores we found no list."
  },
  "sourceClass": "policy"
 },
 "windowCandidates": {
  "header": "Claim window: sources disagree. Check your deadline in Seller Central.",
  "candidateLine": "{days_or_text} (Amazon.{mk} seller forum post, {date}) {link}",
  "otherStoreLabel": "From Amazon.{mk}, not your store",
  "possiblyOpen": "Possibly open: inside at least one of the windows above. File as soon as you can and confirm the deadline in Seller Central.",
  "possiblyExpired": "Possibly expired: past every window we found. Confirm in Seller Central before you drop it; some cases are still accepted.",
  "unknown": "We could not work out the date of the event from your file, so we cannot compare it with the windows.",
  "rule": "possiblyExpired only if past EVERY candidate; possiblyOpen if inside ANY; never show a single deadline.",
  "sourceClass": "policy"
 },
 "singleSource": {
  "badge": "One source",
  "tooltip": "Based on one Amazon seller forum post. Confirm in Seller Central before you rely on it.",
  "sourceClass": "policy"
 },
 "forumSourceLine": "From an Amazon seller forum post of {date}. The author name shown there says Amazon; we cannot verify it. Confirm in Seller Central.",
 "documentsRequiredNotSufficient": "These documents are required. They do not guarantee approval: Amazon can close a case for a reason this list does not cover.",
 "aprl2026_12_10": {
  "banner": "From 10 December 2026, for seller-fulfilled orders in the UK, Germany, France, Italy and Spain, Amazon refunds the customer automatically when a prepaid-label return is lost in transit or refused at delivery. You usually cannot claim it back, so we do not suggest a SAFE-T claim for these returns.",
  "exceptionLine": "If the return was carried by an Amazon-operated or Amazon-contracted carrier and was lost, a SAFE-T claim may still be possible.",
  "stillOpen": "Damaged, materially different or fraudulent returns can still be claimed with SAFE-T. Check the deadline in Seller Central.",
  "beforeDate": "Returns before 10 December 2026: we have no source for how the change applies, so we show no suggestion.",
  "source": "Amazon.de seller forum post of 2026-11-25 https://sellercentral.amazon.de/seller-forums/discussions/t/8f829e3d-093b-44a3-ae69-5ea9d23d6d55",
  "flag": "singleSource",
  "sourceClass": "policy"
 },
 "certifiedDimensionsDE": {
  "line": "On Amazon.de, sellers registered outside Germany are charged FBA fees on their certified package dimensions, measured with a tape measure or similar EU-compliant instrument. If you think Amazon's measurement is wrong, you can request a re-measurement. This applies to Amazon.de only.",
  "source": "Amazon.de seller forum post of 2026-02-19",
  "flag": "singleSource",
  "sourceClass": "policy"
 },
 "referralCategoryUnknown": {
  "en": "Amazon assigns a fee category to each product, and we cannot see it in your settlement file. If you upload your Fee Preview report, we will read the category from it. You can also check the category in Seller Central.",
  "status": "REACHABLE_AS_HELD",
  "evidence": "referral-fee.json verification.categoryAssignment (checked 2026-11-29)",
  "note": "Use when no Fee Preview file is loaded, or the file has no current-fee-category column. This is the only referral category state the engine reaches in this version (HELD_REFERRAL_CATEGORY).",
  "sourceClass": "policy"
 },
 "sourceClassByKey": {
  "notPublished": "policy",
  "windowCandidates": "policy",
  "singleSource": "policy",
  "forumSourceLine": "policy",
  "documentsRequiredNotSufficient": "policy",
  "aprl2026_12_10": "policy",
  "certifiedDimensionsDE": "policy",
  "referralCategoryUnknown": "policy",
  "referralCategoryNotMatched": "policy",
  "referralCategoryStoreNotRead": "policy"
 },
 "sourceClassNote": "Every string is class policy: a platform expectation (Amazon's rules or process), never law. Allowed values are exactly policy or law. Class law needs a cited statutory article; none is cited here, so none is law. When undecided, policy. Never print a platform deadline as a legal requirement. For a dict entry the field sourceClass applies to every string inside it; plain-string entries are classed only in sourceClassByKey.",
 "referralCategoryNotMatched": {
  "en": "Your Fee Preview report lists the category \"{category}\" for this product. We could not match that name to a published fee category, so we did not check this referral fee.",
  "status": "SPECIFIED_UNREACHABLE",
  "note": "Use when the column exists but the value is not an exact match to a pack category name. {category} is the Fee Preview's own value, shown verbatim and escaped. Never match by similarity. Unreachable in feat/sfa-v2 @8eafb47: the engine has one referral state, not_determinable. Becomes reachable only with a real Fee Preview whose values equal the published pack names.",
  "sourceClass": "policy"
 },
 "referralCategoryStoreNotRead": {
  "en": "We cannot read the referral category for {store} yet, so we did not check referral fees for these products.",
  "status": "SPECIFIED_UNREACHABLE",
  "note": "Use for UK, DE, ES, FR, IT until the Fee Preview columns for that store are verified. Uses a store name, never a claim about Amazon. Unreachable in feat/sfa-v2 @8eafb47: the engine has one referral state, not_determinable. Becomes reachable only with a real Fee Preview whose values equal the published pack names.",
  "sourceClass": "policy"
 }
};
export const FEE_EVENTS = {
 "purpose": "Dated, Amazon-announced fee events. A fee step on one of these dates is a published change, not by itself an error. Used to explain D1/D2 steps, never to excuse a charge that differs from the published rate.",
 "accessedOn": "2026-11-29",
 "events": [
  {
   "date": "2025-12-15",
   "scope": "UK, DE, FR, IT, ES (parcels); all European stores (Clothing and Accessories referral 8% to 5% up to 15, 15% to 10% for 15-20)",
   "what": "FBA parcel fulfilment fee reduction (average -0.26 GBP / -0.32 EUR); referral reduction for Clothing and Accessories",
   "sources": [
    "https://sell.amazon.co.uk/pricing",
    "https://sell.amazon.de/en/preisgestaltung"
   ],
   "id": "2025-12-15-0",
   "marketplaces": [
    "UK",
    "DE",
    "FR",
    "IT",
    "ES"
   ],
   "feeTypes": [
    "fba_fulfilment_parcel"
   ],
   "direction": "decrease",
   "magnitude": "average -0.26 GBP / -0.32 EUR; per-tier amounts in packs",
   "explainsStep": true,
   "exclusions": [],
   "scopeStructured": {
    "fees": [
     "fba_fulfilment_parcel"
    ],
    "stores": [
     "UK",
     "DE",
     "FR",
     "IT",
     "ES"
    ],
    "programmes": [
     "FBA"
    ],
    "sizeTiers": [
     "Small parcel",
     "Standard parcel"
    ],
    "deliveryTypes": "not_stated",
    "notStated": [
     "envelope tiers",
     "which delivery programme columns (local, pan-EU, CEP, DE-only) moved"
    ]
   },
   "published": {
    "kind": "amount_table_new_values_only",
    "averageChange": {
     "gbp": -0.26,
     "eur": -0.32,
     "per": "unit, average"
    },
    "amountsIn": [
     "uk/fba-fulfilment-standard-uk-nonpeak",
     "de/fba-fulfilment-standard-cep-nonpeak",
     "de/fba-fulfilment-standard-deonly-nonpeak",
     "es/fba-fulfilment-standard",
     "fr/fba-fulfilment-standard",
     "it/fba-fulfilment-standard"
    ],
    "oldValuesHeld": false
   },
   "explainsPlainFbaStep": true,
   "mayHoldWithoutRate": false
  },
  {
   "date": "2026-01-05",
   "scope": "all European stores",
   "what": "Referral cuts: Home Products (new category) 15% to 8% up to 20; Pet Clothing and Food 15% to 5% up to 10; Grocery and Gourmet and Vitamins, Minerals and Supplements 8% to 5% up to 10. Low-Price FBA extended to price at or below 20 in most categories",
   "sources": [
    "https://sell.amazon.co.uk/pricing",
    "https://sell.amazon.de/en/preisgestaltung"
   ],
   "id": "2026-01-05-0",
   "marketplaces": [
    "UK",
    "DE",
    "FR",
    "IT",
    "ES",
    "NL",
    "SE",
    "PL",
    "BE"
   ],
   "feeTypes": [
    "referral"
   ],
   "direction": "decrease",
   "categories": [
    "Home Products",
    "Pet Clothing and Food",
    "Grocery and Gourmet",
    "Vitamins, Minerals and Supplements"
   ],
   "lowPriceExtended": true,
   "explainsStep": true,
   "scopeStructured": {
    "fees": [
     "referral"
    ],
    "stores": [
     "UK",
     "DE",
     "FR",
     "IT",
     "ES",
     "NL",
     "SE",
     "PL",
     "BE"
    ],
    "programmes": [
     "not_applicable"
    ],
    "sizeTiers": "not_applicable",
    "deliveryTypes": "not_applicable",
    "categories": [
     "Home Products",
     "Pet Clothing and Food",
     "Grocery and Gourmet",
     "Vitamins, Minerals and Supplements"
    ],
    "alsoChanges": [
     "low_price_fba_eligibility (price at or below 20 in most categories)"
    ]
   },
   "published": {
    "kind": "rate_table_by_category",
    "rates": [
     {
      "category": "Home Products",
      "fromPct": 15,
      "toPct": 8,
      "priceUpTo": 20
     },
     {
      "category": "Pet Clothing and Food",
      "fromPct": 15,
      "toPct": 5,
      "priceUpTo": 10
     },
     {
      "category": "Grocery and Gourmet",
      "fromPct": 8,
      "toPct": 5,
      "priceUpTo": 10
     },
     {
      "category": "Vitamins, Minerals and Supplements",
      "fromPct": 8,
      "toPct": 5,
      "priceUpTo": 10
     }
    ]
   },
   "explainsPlainFbaStep": false,
   "mayHoldWithoutRate": false
  },
  {
   "date": "2026-01-15",
   "scope": "US",
   "what": "2026 US referral and FBA fee changes, average +0.08 USD per unit, no new fee types",
   "sources": [
    "https://sellingpartners.aboutamazon.com/update-to-u-s-referral-and-fulfillment-by-amazon-fees-for-2026"
   ],
   "id": "2026-01-15-0",
   "marketplaces": [
    "US"
   ],
   "feeTypes": [
    "referral",
    "fba_fulfilment"
   ],
   "direction": "mixed",
   "magnitude": "average +0.08 USD per unit; per-tier amounts not read",
   "explainsStep": true,
   "amountsAvailable": false,
   "scopeStructured": {
    "fees": [
     "referral",
     "fba_fulfilment"
    ],
    "stores": [
     "US"
    ],
    "programmes": [
     "FBA"
    ],
    "sizeTiers": "not_stated",
    "deliveryTypes": "not_stated"
   },
   "published": {
    "kind": "average_only",
    "averageChange": {
     "usd": 0.08,
     "per": "unit, average"
    },
    "amountsAvailable": false
   },
   "explainsPlainFbaStep": true,
   "mayHoldWithoutRate": true
  },
  {
   "date": "2026-02-01",
   "scope": "Europe (non-parcel changes of the 2026 card)",
   "what": "Rate card footnote: fulfilment fees for parcels updated from 2025-12-15, all other changes effective 2026-02-01. Which tiers moved on 2026-02-01 was not read",
   "sources": [
    "https://m.media-amazon.com/images/G/02/sell/images/261014-FBA-Rate-Card-EN.pdf"
   ],
   "id": "2026-02-01-0",
   "marketplaces": [
    "UK",
    "DE",
    "FR",
    "IT",
    "ES"
   ],
   "feeTypes": [
    "unspecified_non_parcel"
   ],
   "direction": "unknown",
   "explainsStep": false,
   "note": "Which tiers moved was not read: do NOT use this event to excuse any step.",
   "scopeStructured": {
    "fees": [
     "unspecified_non_parcel"
    ],
    "stores": [
     "UK",
     "DE",
     "FR",
     "IT",
     "ES"
    ],
    "programmes": [
     "FBA"
    ],
    "sizeTiers": "not_stated",
    "deliveryTypes": "not_stated"
   },
   "published": {
    "kind": "none",
    "note": "Amazon says other changes took effect on this date; which tiers moved was not read"
   },
   "explainsPlainFbaStep": false,
   "mayHoldWithoutRate": true
  },
  {
   "date": "2026-02-16",
   "scope": "US seller-fulfilled",
   "what": "SAFE-T claim filing window 60 days to 30 days",
   "sources": [
    "https://sellercentral.amazon.com/seller-forums/discussions/t/d95b0e44-60fc-4c16-b690-3626c9a3c43c"
   ],
   "id": "2026-02-16-0",
   "marketplaces": [
    "US"
   ],
   "feeTypes": [
    "safet_claim_window"
   ],
   "direction": "tighter",
   "kind": "claim_window_not_fee",
   "scopeStructured": {
    "fees": [
     "safet_claim_window"
    ],
    "stores": [
     "US"
    ],
    "programmes": [
     "not_applicable"
    ],
    "sizeTiers": "not_applicable",
    "deliveryTypes": "not_applicable"
   },
   "published": {
    "kind": "not_a_fee"
   },
   "explainsPlainFbaStep": false,
   "mayHoldWithoutRate": false
  },
  {
   "date": "2026-04-17",
   "scope": "US and Canada FBA; Remote Fulfillment with FBA from the US into Canada, Mexico, Brazil",
   "what": "3.5% fuel and logistics-related surcharge on fulfilment fees",
   "sources": [
    "https://sellercentral.amazon.com/seller-forums/discussions/t/7cbc0233-ee5b-4359-978a-dee7cad5c6f4"
   ],
   "id": "2026-04-17-0",
   "marketplaces": [
    "US"
   ],
   "feeTypes": [
    "fuel_logistics_surcharge"
   ],
   "direction": "increase",
   "ratePct": 3.5,
   "appliesTo": "fulfilment fees",
   "explainsStep": true,
   "scopeStructured": {
    "fees": [
     "fuel_logistics_surcharge"
    ],
    "stores": [
     "US"
    ],
    "programmes": [
     "FBA",
     "RemoteFulfilmentWithFBA"
    ],
    "sizeTiers": "all",
    "deliveryTypes": "not_stated",
    "alsoStores": [
     "Canada (not a store this tool reads)"
    ]
   },
   "published": {
    "kind": "rate_pct",
    "ratePct": 3.5,
    "previousRatePct": 0,
    "base": "fulfilment fees"
   },
   "explainsPlainFbaStep": true,
   "mayHoldWithoutRate": false
  },
  {
   "date": "2026-04-17",
   "scope": "UK, FR, DE, IT, ES, PL, SE, NL, IE, BE FBA",
   "what": "Fuel and logistics-related surcharge of 1.5% on fulfilment fees starts",
   "sources": [
    "https://m.media-amazon.com/images/G/02/sell/images/260410-FBA-Rate-Card-ES.pdf"
   ],
   "id": "2026-04-17-1",
   "marketplaces": [
    "UK",
    "FR",
    "DE",
    "IT",
    "ES",
    "PL",
    "SE",
    "NL",
    "IE",
    "BE"
   ],
   "feeTypes": [
    "fuel_logistics_surcharge"
   ],
   "direction": "increase",
   "ratePct": 1.5,
   "appliesTo": "fulfilment fees",
   "explainsStep": true,
   "sourceExcerpt": "Apr 2026 rate card (Spanish), page 6 note: 'Con entrada en vigor el 17 de abril de 2026, se aplicara un recargo por combustible y logistica del 1,5 % a las tarifas de gestion logistica' (accents omitted here). Excerpt, translated by us: from 2026-04-17 a 1.5% surcharge applies to fulfilment fees in the listed stores.",
   "scopeStructured": {
    "fees": [
     "fuel_logistics_surcharge"
    ],
    "stores": [
     "UK",
     "FR",
     "DE",
     "IT",
     "ES",
     "PL",
     "SE",
     "NL",
     "IE",
     "BE"
    ],
    "programmes": [
     "FBA"
    ],
    "sizeTiers": "all",
    "deliveryTypes": "not_stated",
    "alsoAppliesTo": [
     "MCF (title of the EU staff post, forum, not an Amazon document)"
    ]
   },
   "published": {
    "kind": "rate_pct",
    "ratePct": 1.5,
    "previousRatePct": 0,
    "base": "fulfilment fees"
   },
   "explainsPlainFbaStep": true,
   "mayHoldWithoutRate": false
  },
  {
   "date": "2026-05-02",
   "scope": "US Buy with Prime; US and Canada Multi-Channel Fulfillment",
   "what": "same 3.5% surcharge",
   "sources": [
    "https://sellercentral.amazon.com/seller-forums/discussions/t/7cbc0233-ee5b-4359-978a-dee7cad5c6f4"
   ],
   "id": "2026-05-02-0",
   "marketplaces": [
    "US"
   ],
   "feeTypes": [
    "fuel_logistics_surcharge"
   ],
   "programs": [
    "MCF",
    "BuyWithPrime"
   ],
   "direction": "increase",
   "ratePct": 3.5,
   "explainsStep": true,
   "scopeStructured": {
    "fees": [
     "fuel_logistics_surcharge"
    ],
    "stores": [
     "US"
    ],
    "programmes": [
     "MCF",
     "BuyWithPrime"
    ],
    "sizeTiers": "all",
    "deliveryTypes": "not_stated",
    "alsoStores": [
     "Canada MCF (not a store this tool reads)"
    ],
    "excludesProgrammes": [
     "FBA"
    ]
   },
   "published": {
    "kind": "rate_pct",
    "ratePct": 3.5,
    "previousRatePct": 0,
    "base": "fulfilment fees"
   },
   "explainsPlainFbaStep": false,
   "mayHoldWithoutRate": false
  },
  {
   "date": "2026-10-15",
   "scope": "UK and Germany FBA (rate card also shows the CEP column)",
   "what": "Festive peak fulfilment fees start (until 2027-01-14); parcels and, in the UK, large and extra-large envelopes cost more; oversize and Low-Price unchanged; apparel excluded per the card",
   "sources": [
    "https://m.media-amazon.com/images/G/02/sell/images/261014-FBA-Rate-Card-EN.pdf"
   ],
   "id": "2026-10-15-0",
   "marketplaces": [
    "UK",
    "DE"
   ],
   "feeTypes": [
    "fba_fulfilment_peak"
   ],
   "direction": "increase",
   "endsOn": "2027-01-14",
   "appliesToSizes": [
    "small parcel",
    "standard parcel",
    "UK large envelope",
    "UK extra-large envelope"
   ],
   "excludes": [
    "oversize",
    "Low-Price FBA",
    "apparel per the card",
    "DE cross-border delivery (forum d8c34b0b, staff scope post 2026-07-14)"
   ],
   "noPeakIn": [
    "FR",
    "IT",
    "ES"
   ],
   "explainsStep": true,
   "rateSource": "peak packs (de/uk fba-fulfilment-*-peak)",
   "packRefs": "see engine-rules.md",
   "scopeStructured": {
    "fees": [
     "fba_fulfilment_peak"
    ],
    "stores": [
     "UK",
     "DE"
    ],
    "programmes": [
     "FBA"
    ],
    "sizeTiers": [
     "Small parcel",
     "Standard parcel",
     "UK large envelope",
     "UK extra-large envelope"
    ],
    "deliveryTypes": "CEP and DE-only columns both shown; DE cross-border excluded per a staff post (forum)",
    "excludes": [
     "oversize",
     "Low-Price FBA",
     "apparel per the card"
    ]
   },
   "published": {
    "kind": "amount_table",
    "amountsIn": [
     "uk/fba-fulfilment-standard-uk-peak",
     "de/fba-fulfilment-standard-cep-peak",
     "de/fba-fulfilment-standard-deonly-peak"
    ],
    "previousAmountsIn": [
     "uk/fba-fulfilment-standard-uk-nonpeak",
     "de/fba-fulfilment-standard-cep-nonpeak",
     "de/fba-fulfilment-standard-deonly-nonpeak"
    ]
   },
   "explainsPlainFbaStep": true,
   "mayHoldWithoutRate": false
  },
  {
   "date": "2026-11-02",
   "scope": "UK, FR, DE, IT, ES, PL, SE, NL, IE, BE FBA",
   "what": "Fuel and logistics-related surcharge rises from 1.5% to 2% of fulfilment fees",
   "sources": [
    "https://m.media-amazon.com/images/G/02/sell/images/261014-FBA-Rate-Card-EN.pdf"
   ],
   "id": "2026-11-02-0",
   "marketplaces": [
    "UK",
    "FR",
    "DE",
    "IT",
    "ES",
    "PL",
    "SE",
    "NL",
    "IE",
    "BE"
   ],
   "feeTypes": [
    "fuel_logistics_surcharge"
   ],
   "direction": "increase",
   "ratePct": 2,
   "previousRatePct": 1.5,
   "previousFrom": "2026-04-17",
   "appliesTo": "fulfilment fees, on top of peak fees, not the sale price",
   "explainsStep": true,
   "scopeStructured": {
    "fees": [
     "fuel_logistics_surcharge"
    ],
    "stores": [
     "UK",
     "FR",
     "DE",
     "IT",
     "ES",
     "PL",
     "SE",
     "NL",
     "IE",
     "BE"
    ],
    "programmes": [
     "FBA"
    ],
    "sizeTiers": "all",
    "deliveryTypes": "not_stated",
    "alsoAppliesTo": [
     "MCF (title of the EU staff post, forum, not an Amazon document)"
    ]
   },
   "published": {
    "kind": "rate_pct",
    "ratePct": 2,
    "previousRatePct": 1.5,
    "base": "fulfilment fees"
   },
   "explainsPlainFbaStep": true,
   "mayHoldWithoutRate": false
  },
  {
   "date": "2027-01-15",
   "scope": "US",
   "what": "2027 US fulfilment fee changes announced 2026-11-05: average +0.19 USD per unit sold (about 0.8% of average selling price); some fees up, some down; per-size amounts not read. FBA fuel and logistics surcharge unchanged",
   "sources": [
    "https://sellingpartners.aboutamazon.com/update-to-us-referral-and-fulfillment-by-amazon-fees-for-2027"
   ],
   "id": "2027-01-15-0",
   "marketplaces": [
    "US"
   ],
   "feeTypes": [
    "referral",
    "fba_fulfilment"
   ],
   "direction": "mixed",
   "magnitude": "average +0.19 USD per unit; amounts not read",
   "explainsStep": true,
   "amountsAvailable": false,
   "note": "Future event relative to the 2026-11-29 read. Announcement says most changes take effect on 2027-01-15.",
   "scopeStructured": {
    "fees": [
     "referral",
     "fba_fulfilment"
    ],
    "stores": [
     "US"
    ],
    "programmes": [
     "FBA",
     "MCF",
     "AWD"
    ],
    "sizeTiers": [
     "small standard-size",
     "large standard-size"
    ],
    "priceCondition": "items priced above 50 USD (referral)",
    "promotions": [
     "Buy X Get Y"
    ],
    "deliveryTypes": "not_stated",
    "notStated": [
     "amounts per tier"
    ],
    "unchangedByStatement": [
     "FBA fuel and logistics surcharge"
    ]
   },
   "published": {
    "kind": "average_only",
    "averageChange": {
     "usd": 0.19,
     "per": "unit sold, average (about 0.8% of average selling price)"
    },
    "amountsAvailable": false
   },
   "explainsPlainFbaStep": true,
   "mayHoldWithoutRate": true
  },
  {
   "date": "2027-01-15",
   "scope": "UK and Germany FBA",
   "what": "Festive peak ends; fees revert to non-peak rates",
   "sources": [
    "https://m.media-amazon.com/images/G/02/sell/images/261014-FBA-Rate-Card-EN.pdf"
   ],
   "id": "2027-01-15-1",
   "marketplaces": [
    "UK",
    "DE"
   ],
   "feeTypes": [
    "fba_fulfilment_peak"
   ],
   "direction": "decrease",
   "kind": "peak_ends",
   "scopeStructured": {
    "fees": [
     "fba_fulfilment_peak"
    ],
    "stores": [
     "UK",
     "DE"
    ],
    "programmes": [
     "FBA"
    ],
    "sizeTiers": [
     "Small parcel",
     "Standard parcel",
     "UK large envelope",
     "UK extra-large envelope"
    ],
    "deliveryTypes": "same as the 2026-10-15 event"
   },
   "published": {
    "kind": "amount_table",
    "amountsIn": [
     "uk/fba-fulfilment-standard-uk-nonpeak",
     "de/fba-fulfilment-standard-cep-nonpeak",
     "de/fba-fulfilment-standard-deonly-nonpeak"
    ],
    "statement": "Rate card of 2026-11-02, page 7: from 2027-01-15 fees 'will revert back to the non-peak period rates, which are unchanged from the 2026 non-peak rates'"
   },
   "explainsPlainFbaStep": false,
   "mayHoldWithoutRate": false
  },
  {
   "date": "2027-02-01",
   "scope": "US",
   "what": "Storage utilization surcharge eliminated; aged inventory surcharge merged with monthly storage into one age-based rate; low-inventory-level fee changes (28 days of supply, forward and backward sales)",
   "sources": [
    "https://sellingpartners.aboutamazon.com/update-to-us-referral-and-fulfillment-by-amazon-fees-for-2027"
   ],
   "id": "2027-02-01-0",
   "marketplaces": [
    "US"
   ],
   "feeTypes": [
    "aged_inventory",
    "aged_inventory_surcharge",
    "low_inventory_level",
    "monthly_storage",
    "storage",
    "storage_utilization_surcharge"
   ],
   "direction": "restructure",
   "explainsStep": true,
   "amountsAvailable": false,
   "notVerified": "A claim that the 3.5% surcharge also applies to AWD and MCD transport fees came only from a secondary news source and is not carried.",
   "scopeStructured": {
    "fees": [
     "storage_utilization_surcharge",
     "aged_inventory_surcharge",
     "monthly_storage",
     "low_inventory_level"
    ],
    "stores": [
     "US"
    ],
    "programmes": [
     "FBA"
    ],
    "sizeTiers": "not_applicable",
    "deliveryTypes": "not_applicable"
   },
   "published": {
    "kind": "none",
    "amountsAvailable": false,
    "note": "restructure; amounts not read"
   },
   "explainsPlainFbaStep": false,
   "mayHoldWithoutRate": true
  }
 ],
 "howToUse": "explainsStep true: a fee step on or just after effectiveDate in that marketplace and feeType may be labelled a published change IF the new amount equals the published new rate in the pack. If it differs from the pack rate it is still a finding. explainsStep false: never excuse a step.",
 "referralBands": "Referral band crossings: the referral packs (sfa/src/rulepack/packs/<mk>/referral-fee.json, schemaKind referral_rates) hold per fee category model flat, marginal (segments upTo/pct), threshold_whole_price (upTo, pctUpTo, pctAbove: the WHOLE price takes one rate) or threshold_bands_whole_price (bands). Bands apply to total price (item, shipping, gift wrap). The engine must compute the expected referral fee from the pack for each order price before comparing, and never a price-move guard. A SKU-to-category map is needed; without it the engine can only test whether a given rate is a valid rate for ANY category.",
 "fieldGuide": {
  "scopeStructured": "Machine-readable scope. fees, stores, programmes, sizeTiers, deliveryTypes, categories. The value 'not_stated' means Amazon's text does not say; 'not_applicable' means the field has no meaning for this event. The prose 'scope' field is for people only and must never be parsed.",
  "published": "What the event publishes. kind: rate_pct (a percentage), amount_table (new amounts held in the named packs), amount_table_new_values_only (new amounts held, old not), rate_table_by_category, average_only (only an average change, no per-item amount), none, not_a_fee, peak_ends.",
  "explainsPlainFbaStep": "true only if the event can explain a step in a plain FBA fulfilment line. false for MCF, Buy with Prime, referral, storage and claim-window events, and for any event with explainsStep false.",
  "mayHoldWithoutRate": "true only where the event publishes no rate and no per-item amount (kind average_only or none). Only these events may hold a finding in the 'a change falls in this window' sense. An event that publishes a rate or amounts must be compared with it, never used to hold a step it does not match.",
  "surchargeLine": "Amazon does not say in any document read whether the surcharge appears as its own settlement line or inside the fulfilment fee line. Do not assume either."
 }
};
