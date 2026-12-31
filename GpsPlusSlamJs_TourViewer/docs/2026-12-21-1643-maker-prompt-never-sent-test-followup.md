# Follow-up: a test that the character maker never sends the typed description

## What

"New character" of `theater-skeleton.html` says the page does not send the prompt anywhere. Its e2e test in `playwright-tests/character-maker.spec.js` pins that sentence, not the behaviour behind it.

## Proposal

- Add an e2e check over the way of a new character (describe, copy the prompt, bring the picture) that records every request with `page.on("request")` and asserts that no request URL or body contains the typed description.
- It would catch a later change that logs the description (a logged line rides along in an error report) or sends it to a service.

## Why it is not done now

The sentence is true today: no module behind the page has a `log.*` call with the description, and its only outgoing path is the user's own share of the exchange file. The check is an improvement, not a fix.
