#!/usr/bin/env python3
# W1 fixtures: written from PUBLIC documentation of the Flat File V2 settlement report, not from our parser or engine.
# Every layout choice below cites its public source in fixtures/README.md. Nothing here is a real seller file; IDs are invented.
import os, codecs
H = ['settlement-id','settlement-start-date','settlement-end-date','deposit-date','total-amount','currency','transaction-type','order-id','merchant-order-id','adjustment-id','shipment-id','marketplace-name','amount-type','amount-description','amount','fulfillment-id','posted-date','posted-date-time','order-item-code','merchant-order-item-id','merchant-adjustment-item-id','sku','quantity-purchased','promotion-id']
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')
def row(**kw):
    bad = [k for k in kw if k.replace('_','-') not in H]; assert not bad, bad
    return '\t'.join(kw.get(h.replace('-','_'), '') for h in H)
def write(name, lines, enc='utf-8', bom=False, nl='\n'):
    data = nl.join(lines) + nl
    with open(os.path.join(OUT, name), 'wb') as f:
        if bom: f.write(codecs.BOM_UTF8 if enc == 'utf-8' else b'')
        f.write(data.encode(enc))
hdr = '\t'.join(H)

# F1 US layout seen in a public vendor sample: summary row first (settlement dates, total, currency), detail rows carry blank settlement fields and blank currency, fulfillment-id holds AFN, ISO dates with UTC.
o='111-0000001-0000001'
def us(desc_type, desc, amt, oid=o, oic='70000000000001', sku='SKU-A', typ='Order', day='2025-10-03', t='2025-10-03 14:02:11 UTC'):
    return row(settlement_id='90000000001', transaction_type=typ, order_id=oid, marketplace_name='Amazon.com', amount_type=desc_type, amount_description=desc, amount=amt, fulfillment_id='AFN', posted_date=day, posted_date_time=t, order_item_code=oic, sku=sku, quantity_purchased='1')
write('f1-us-summary-currency-only.tsv', [hdr,
  row(settlement_id='90000000001', settlement_start_date='2025-10-01 08:00:00 UTC', settlement_end_date='2025-10-15 08:00:00 UTC', deposit_date='2025-10-17 08:00:00 UTC', total_amount='26.48', currency='USD'),
  us('ItemPrice','Principal','39.98'), us('ItemPrice','Tax','3.30'), us('ItemPrice','Shipping','5.00'),
  us('ItemWithheldTax','MarketplaceFacilitatorTax-Principal','-3.30'), us('ItemFees','Commission','-6.00'),
  us('ItemFees','FBAPerUnitFulfillmentFee','-7.50'), us('ItemFees','ShippingChargeback','-5.00')])

# F2 same file but currency repeated on every row (the other plausible real layout; V1 documentation says every row carries the settlement currency).
rows=[hdr, row(settlement_id='90000000002', settlement_start_date='2025-10-01 08:00:00 UTC', settlement_end_date='2025-10-15 08:00:00 UTC', deposit_date='2025-10-17 08:00:00 UTC', total_amount='26.48', currency='USD')]
for t,d,a in [('ItemPrice','Principal','39.98'),('ItemPrice','Tax','3.30'),('ItemPrice','Shipping','5.00'),('ItemWithheldTax','MarketplaceFacilitatorTax-Principal','-3.30'),('ItemFees','Commission','-6.00'),('ItemFees','FBAPerUnitFulfillmentFee','-7.50'),('ItemFees','ShippingChargeback','-5.00')]:
    rows.append(row(settlement_id='90000000002', currency='USD', transaction_type='Order', order_id=o, marketplace_name='Amazon.com', amount_type=t, amount_description=d, amount=a, fulfillment_id='AFN', posted_date='2025-10-03', posted_date_time='2025-10-03 14:02:11 UTC', order_item_code='70000000000001', sku='SKU-A', quantity_purchased='1'))
write('f2-us-currency-every-row.tsv', rows)

# F3 UK/EU dotted dates with time and UTC, decimal point (UK) ; and DE decimal comma with thousands dot, dotted dates.
def eu(sid, cur, mkt, oid, t, d, a, day, tm, sku='DE-SKU-1', oic='80000000000001', typ='Order'):
    return row(settlement_id=sid, currency=cur, transaction_type=typ, order_id=oid, marketplace_name=mkt, amount_type=t, amount_description=d, amount=a, fulfillment_id='AFN', posted_date=day, posted_date_time=tm, order_item_code=oic, sku=sku, quantity_purchased='1')
write('f3-uk-dotted-dates-point-decimal.tsv', [hdr,
  row(settlement_id='91000000001', settlement_start_date='25.10.2024 00:00:00 UTC', settlement_end_date='08.11.2024 00:00:00 UTC', deposit_date='11.11.2024 00:00:00 UTC', total_amount='1234.50', currency='GBP'),
  eu('91000000001','GBP','Amazon.co.uk','203-0000001-0000001','ItemPrice','Principal','1,250.00','25.10.2024','25.10.2024 14:28:39 UTC','UK-1'),
  eu('91000000001','GBP','Amazon.co.uk','203-0000001-0000001','ItemFees','Commission','-15.50','25.10.2024','25.10.2024 14:28:39 UTC','UK-1')])
write('f4-de-decimal-comma-thousands-dot.tsv', [hdr,
  row(settlement_id='92000000001', settlement_start_date='25.10.2024 00:00:00 UTC', settlement_end_date='08.11.2024 00:00:00 UTC', deposit_date='11.11.2024 00:00:00 UTC', total_amount='1.120,05', currency='EUR'),
  eu('92000000001','EUR','Amazon.de','028-0000001-0000001','ItemPrice','Principal','1.250,00','25.10.2024','25.10.2024 14:28:39 UTC'),
  eu('92000000001','EUR','Amazon.de','028-0000001-0000001','ItemFees','Commission','-129,95','25.10.2024','25.10.2024 14:28:39 UTC')])

# F5 identifier columns carry different things by transaction-type (public GitHub issue 5353): FBAFees row has an FBA shipment id in order-id; Reversal row has empty order-id and the shipment id in shipment-id; AWD rows carry the literal Amazon in fulfillment-id.
write('f5-identifier-columns-by-type.tsv', [hdr,
  row(settlement_id='93000000001', settlement_start_date='2026-07-01 08:00:00 UTC', settlement_end_date='2026-07-15 08:00:00 UTC', deposit_date='2026-07-17 08:00:00 UTC', total_amount='-120.48', currency='USD'),
  row(settlement_id='93000000001', transaction_type='FBAFees', order_id='FBA19CD9HGQ8', marketplace_name='Amazon.com', amount_type='Inbound Defect Fee', amount_description='Base fee', amount='-128.00', posted_date='2026-07-03', posted_date_time='2026-07-03 10:00:00 UTC'),
  row(settlement_id='93000000001', transaction_type='other-transaction - Reversal', shipment_id='FBA19CD9HGQ8', marketplace_name='Amazon.com', amount_type='Inbound Defect Fee', amount_description='Inbound Defect Fee - Shipments delivered to the wrong location', amount='7.52', sku='FC-CODE-1', posted_date='2026-07-04', posted_date_time='2026-07-04 10:00:00 UTC'),
  row(settlement_id='93000000001', transaction_type='ServiceFee', marketplace_name='Amazon.com', amount_type='Storage fee', amount_description='AWD storage fee', amount='-0.00', fulfillment_id='Amazon', posted_date='2026-07-05', posted_date_time='2026-07-05 10:00:00 UTC')])

# F6 two settlements in one file, two currencies (Europe unified account style), each with its own summary row. Public docs say all data in ONE settlement has the same currency.
def two(sid,cur,mkt,oid,amt1,amt2,tot,sku,start,end,dep):
    return [row(settlement_id=sid, settlement_start_date=start, settlement_end_date=end, deposit_date=dep, total_amount=tot, currency=cur),
      row(settlement_id=sid, currency=cur, transaction_type='Order', order_id=oid, marketplace_name=mkt, amount_type='ItemPrice', amount_description='Principal', amount=amt1, fulfillment_id='AFN', posted_date='2025-03-05', posted_date_time='2025-03-05 09:00:00 UTC', order_item_code='9'+sid[-9:], sku=sku, quantity_purchased='1'),
      row(settlement_id=sid, currency=cur, transaction_type='Order', order_id=oid, marketplace_name=mkt, amount_type='ItemFees', amount_description='Commission', amount=amt2, fulfillment_id='AFN', posted_date='2025-03-05', posted_date_time='2025-03-05 09:00:00 UTC', order_item_code='9'+sid[-9:], sku=sku, quantity_purchased='1')]
write('f6-two-settlements-two-currencies.tsv', [hdr] + two('94000000001','GBP','Amazon.co.uk','204-0000001-0000001','20.00','-3.00','17.00','UK-1','2025-03-01 00:00:00 UTC','2025-03-14 00:00:00 UTC','2025-03-17 00:00:00 UTC') + two('94000000002','EUR','Amazon.de','028-0000002-0000002','20.00','-3.00','17.00','DE-1','2025-03-01 00:00:00 UTC','2025-03-14 00:00:00 UTC','2025-03-17 00:00:00 UTC'))

# F7 India: INR, Indian marketplace name, dd-mm style is NOT documented; keep the documented ISO-with-UTC form.
write('f7-in-inr.tsv', [hdr, row(settlement_id='95000000001', settlement_start_date='2025-09-01 00:00:00 UTC', settlement_end_date='2025-09-15 00:00:00 UTC', deposit_date='2025-09-18 00:00:00 UTC', total_amount='1,499.00', currency='INR'),
  row(settlement_id='95000000001', currency='INR', transaction_type='Order', order_id='402-0000001-0000001', marketplace_name='Amazon.in', amount_type='ItemPrice', amount_description='Principal', amount='1,499.00', fulfillment_id='AFN', posted_date='2025-09-02', posted_date_time='2025-09-02 05:00:00 UTC', order_item_code='71000000000001', sku='IN-1', quantity_purchased='1')])

# F8 encodings: UTF-8 with BOM; UTF-16LE with BOM; Windows-1252 (accented SKU); Shift_JIS (Japan store).
f8 = [hdr, row(settlement_id='96000000001', settlement_start_date='2025-10-01 00:00:00 UTC', settlement_end_date='2025-10-15 00:00:00 UTC', deposit_date='2025-10-17 00:00:00 UTC', total_amount='10,00', currency='EUR'),
  row(settlement_id='96000000001', currency='EUR', transaction_type='Order', order_id='028-0000003-0000003', marketplace_name='Amazon.fr', amount_type='ItemPrice', amount_description='Principal', amount='10,00', fulfillment_id='AFN', posted_date='2025-10-03', posted_date_time='2025-10-03 14:02:11 UTC', order_item_code='72000000000001', sku='CAFÉ-1', quantity_purchased='1')]
write('f8a-utf8-bom.tsv', f8, bom=True)
data = ('\n'.join(f8)+'\n')
open(os.path.join(OUT,'f8b-utf16le-bom.tsv'),'wb').write(codecs.BOM_UTF16_LE + data.encode('utf-16-le'))
write('f8c-windows1252.tsv', f8, enc='cp1252')
jp = [hdr, row(settlement_id='97000000001', settlement_start_date='2025-10-01 00:00:00 UTC', settlement_end_date='2025-10-15 00:00:00 UTC', deposit_date='2025-10-17 00:00:00 UTC', total_amount='1000', currency='JPY'),
  row(settlement_id='97000000001', currency='JPY', transaction_type='Order', order_id='503-0000001-0000001', marketplace_name='Amazon.co.jp', amount_type='ItemPrice', amount_description='Principal', amount='1000', fulfillment_id='AFN', posted_date='2025-10-03', posted_date_time='2025-10-03 14:02:11 UTC', order_item_code='73000000000001', sku='商品-1', quantity_purchased='1')]
write('f8d-shift-jis.tsv', jp, enc='cp932')

# F9 CRLF line ends and a trailing blank line; quoted field with a tab inside (damaged line).
write('f9-crlf.tsv', [hdr, row(settlement_id='98000000001', settlement_start_date='2025-10-01 00:00:00 UTC', settlement_end_date='2025-10-15 00:00:00 UTC', deposit_date='2025-10-17 00:00:00 UTC', total_amount='10.00', currency='USD'),
  row(settlement_id='98000000001', currency='USD', transaction_type='Order', order_id='111-0000009-0000009', marketplace_name='Amazon.com', amount_type='ItemPrice', amount_description='Principal', amount='10.00', fulfillment_id='AFN', posted_date='2025-10-03', posted_date_time='2025-10-03 14:02:11 UTC', order_item_code='74000000000001', sku='SKU-Z', quantity_purchased='1'), ''], nl='\r\n')
print('written', sorted(os.listdir(OUT)))
