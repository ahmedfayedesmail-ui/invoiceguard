# Size limit: what each side measures (workstream A)

Limit: 60,000,000 bytes, per file and summed over all files. Refused with TOO_LARGE ("The file is larger than the supported size."), nothing audited, nothing truncated.

| Side | Measures | Where |
| --- | --- | --- |
| Page | the original bytes of each uploaded file | src/runtime/budget.js size() |
| Engine | the UTF-8 size of the decoded text | src/engine/derive/load.js utf8Bytes() |

They agree exactly for UTF-8 and for single-byte files (what Amazon exports): the original bytes ARE the UTF-8 bytes, or UTF-8 is not larger.

Declared boundary, tested (test/a-engine/aggregate-cap-agrees.test.js): the page decides first on original bytes. The engine then decides on the UTF-8 size of the decoded text. The two differ for a file that is not UTF-8 and has characters that take more bytes in UTF-8 than in the original encoding: UTF-16 text from U+0800 up (for example Japanese; 2 bytes in UTF-16, 3 in UTF-8, so up to 1.5 times) and Windows-1252 characters such as the euro sign (1 byte, 3 in UTF-8). For such a file the page can accept and the engine then refuses with TOO_LARGE. The other direction (the engine accepts what the page refused) cannot reach the seller, because the page refuses first. Either way a file over the limit is refused with the same sentence, nothing is audited and nothing is truncated.

So the limit is not proven identical for every encoding. It is identical for UTF-8 and single-byte ASCII and Latin text, and it is stricter at the engine for the cases above. If the page should promise exactly what the engine does, it measures the decoded text where it already decodes. Not required for correctness. Owner: C (page budget).
