# The two surfaces, and the line between them

Wave 5.1 adds a second surface to a product that was one static page. This note says what each one is for, what crosses between them, and what changes for the two promises the static page makes: nothing is sent anywhere, and nothing costs anything.

## The static page (what shipped before this wave)

`web/` is a single page loaded from disk or from any static host. It reads the user's file in the browser, computes in the browser, and keeps nothing. Its tests prove it: no send primitive in any file the browser loads, no storage primitive, a content policy that blocks every route a page could use to send data, and a canary test that tries fifteen of them and finds all of them blocked.

It has no accounts, no server and no cost. It also cannot have a team: with no server there is no one to ask who a person is, and a decision recorded in one browser is invisible to the next.

## The server surface (this wave)

`npm start` runs a Node server on 127.0.0.1. It holds the organization, its people, their roles and grants, the invitations, the audit log and the decisions. It is where a team becomes possible: a second person can sign in, be given one client and no others, decide on that client's findings, and leave a record that survives their browser.

## What crosses the line

Nothing automatic. The two surfaces share no storage, no cookie and no code path:

- The static page never contacts the server. There is no address in it and no primitive to call one.
- The server never reads the static page's state, and the static page never reads the server's.
- A person who uses both moves data between them deliberately, by opening the same workspace file in each.

So the static page's promise stays exactly true for the static page: it sends nothing anywhere. The server's promise is different and is stated in its own words: data stays on the machine, on the loopback interface, and is never sent to any other machine by this code. A server that a team shares would break that promise, and it is not built.

## What changes for anonymity

The static page's privacy sentence is about pseudonymity, not anonymity, and the server does not change that: the workspace fingerprints are salted, not anonymous, and a file holder can test guessed lines. On the server, a decision carries the user key of the person who made it. That is the point of the server: an audit trail needs to know who. A user who wants the static page's "keeps nothing" behaviour should keep using the static page, and the product should say so rather than imply the two are the same thing.

## What changes for cost

Nothing. The server is local, needs no account, no subscription and no third-party service, and the only dependency in the repository is a dev-only browser driver for tests. There is no hosted component to pay for, and none is planned in this wave.

## What the user sees

Two entry points that do not pretend to be one product:

- the static page, for one person checking one file with nothing stored;
- the server's sign-in page, for a team that wants accounts, grants and a record.

The final report says this in one paragraph under "what changes for you", because a user who does not know which one they are in cannot tell what the product is promising.
