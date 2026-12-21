# Follow-up: a test that the character maker never sends the typed description

## What

The prompt step of `characters.html` says the page does not send the prompt anywhere. Its e2e test in `playwright-tests/character-maker.spec.js` pins that sentence, not the behaviour behind it.

## Proposal

- Add an e2e check over the maker flow (describe, copy the prompt, bring a picture, save) that records every request with `page.on("request")` and asserts that no request URL or body contains the typed description.
- It would catch a later change that logs the description (a logged line rides along in an error report) or sends it to a service.

## Why it is not done now

The sentence is true today: `maker-main.ts` has no `log.*` call with the description, and its only outgoing path is the user's own share of the exchange file. The check is an improvement, not a fix.
