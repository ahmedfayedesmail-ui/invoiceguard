# Third-party notices

This file lists every third-party component this build carries, with its version, licence, source and what we changed. It is generated from the installed tree, not written by hand: the table below was produced by reading each package's own `package.json` and listing its licence file on 6 Dec 2026.

Rules this file enforces:

- Every third-party component keeps its copyright notice, its licence text and any NOTICE file. Nothing is stripped, renamed or obfuscated, and no header is removed.
- Where we modify a third-party file, the file carries a modification note and the row above says what changed. Today no third-party file is modified: our own code imports the libraries and never edits them.
- A component appears here even when it is only used to build or test the app, because the repository carries it.

## Carried by the app at runtime

| component | version | licence | source | licence file in package | our modifications |
|---|---|---|---|---|---|
| @tanstack/table-core | 8.21.3 | MIT | https://github.com/TanStack/table | LICENSE | none |

### Fonts shipped as files with the app (added by hand after patch-8, which listed npm packages only)

| component | version | licence | source | licence file beside the component | our modifications |
|---|---|---|---|---|---|
| Inter (400, 500, 600, latin subset, woff2) | not recorded in the tree | SIL OFL 1.1 | https://github.com/rsms/inter | `web/app/styles/fonts/Inter-OFL.txt` | none known; the subset and version are not recorded, to be confirmed |
| JetBrains Mono (400, 500, latin subset, woff2) | not recorded in the tree | SIL OFL 1.1 | https://github.com/JetBrains/JetBrainsMono | `web/app/styles/fonts/JetBrainsMono-OFL.txt` | none known; the subset and version are not recorded, to be confirmed |

The OFL is not on the owner's named licence list (MIT, BSD, Apache-2.0, ISC, 0BSD). It is an exception to confirm with the owner, not a cleared licence. The font files are shipped unmodified and are not sold on their own.

The vendored copy of @tanstack/table-core ships at `web/app/vendor/tanstack-table-core/` (index.mjs, LICENSE, SOURCE.txt), added in 648cef5, copied unmodified from build/lib/index.mjs of the npm package.

Components named in patch-8's reuse notes or in the register but NOT in the shipped tree are deliberately not listed here: Apache ECharts, zrender, tslib, talisman, pdf.js, xlsx-read, fflate. A row goes in with the commit that brings the component in.

## Carried to build and test only

| component | version | licence | source | licence file in package | our modifications |
|---|---|---|---|---|---|
| @puppeteer/browsers | 3.3.0 | Apache-2.0 | https://github.com/puppeteer/puppeteer/tree/main/packages/browsers | **none in the published package** | none |
| ansi-regex | 6.6.0 | MIT | https://github.com/chalk/ansi-regex | license | none |
| ansi-styles | 6.2.3 | MIT | https://github.com/chalk/ansi-styles | license | none |
| chromium-bidi | 157.0.8090-0 | Apache-2.0 | https://github.com/GoogleChromeLabs/chromium-bidi | LICENSE | none |
| cliui | 9.0.1 | ISC | https://github.com/yargs/cliui | LICENSE.txt | none |
| devtools-protocol | 0.0.1724436 | BSD-3-Clause | https://github.com/ChromeDevTools/devtools-protocol | LICENSE | none |
| emoji-regex | 10.6.0 | MIT | https://github.com/mathiasbynens/emoji-regex | LICENSE-MIT.txt | none |
| escalade | 3.2.0 | MIT | https://github.com/lukeed/escalade | license | none |
| get-caller-file | 2.0.5 | ISC | https://github.com/stefanpenner/get-caller-file | LICENSE.md | none |
| get-east-asian-width | 1.7.0 | MIT | https://github.com/sindresorhus/get-east-asian-width | license | none |
| mitt | 3.0.1 | MIT | https://github.com/developit/mitt | LICENSE | none |
| modern-tar | 0.8.7 | MIT | https://github.com/ayuhito/modern-tar | LICENSE | none |
| puppeteer-core | 25.19.0 | Apache-2.0 | https://github.com/puppeteer/puppeteer/tree/main/packages/puppeteer-core | **none in the published package** | none |
| string-width | 8.3.0 | MIT | https://github.com/sindresorhus/string-width | license | none |
| strip-ansi | 7.2.0 | MIT | https://github.com/chalk/strip-ansi | license | none |
| typed-query-selector | 2.12.4 | MIT | https://github.com/g-plane/typed-query-selector | LICENSE | none |
| webdriver-bidi-protocol | 1.0.2 | Apache-2.0 | https://github.com/GoogleChromeLabs/webdriver-bidi-protocol | LICENSE | none |
| wrap-ansi | 9.0.2 | MIT | https://github.com/chalk/wrap-ansi | license | none |
| ws | 8.23.1 | MIT | https://github.com/websockets/ws | LICENSE | none |
| y18n | 5.0.8 | ISC | https://github.com/yargs/y18n | LICENSE | none |
| yargs | 18.2.0 | MIT | https://github.com/yargs/yargs | LICENSE | none |
| yargs-parser | 22.0.0 | ISC | https://github.com/yargs/yargs-parser | LICENSE.txt | none |
| zod | 4.6.7 | MIT | https://github.com/colinhacks/zod | LICENSE | none |

## Notes that a licence table alone would hide

- `puppeteer-core` and `@puppeteer/browsers` declare Apache-2.0 in their `package.json`, and the published tarballs contain **no LICENSE file**. The licence text is therefore not in the tree; it lives in the upstream repository. Both are build/test dependencies and are not part of what the app serves, but the omission is recorded here rather than glossed over.
- `@tanstack/virtual-core` was declared in `package.json` and nothing in the app imported it. A dependency we carry and do not use is a licence surface with no benefit, so it was removed in the same change that adds this file; the lockfile lost exactly that one entry and gained none.
- `@tanstack/table-core` is MIT, and the copyright line in its LICENSE is Tanner Linsley's. Our grid uses its row models; the money figures, the subtotal and the windowing are our own code, so a wrong total cannot come from it.
- The browser binary the tests drive is the system Chrome, not a downloaded one, so no browser licence is carried by this repository.

