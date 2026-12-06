# Burst lab state in a store - followup

Status: open. Filed 2026-12-06.

The experimental burst lab page
(`src/experimental-burst-lab/burst-lab-session.ts`) keeps its lab state
(`checking`, `unavailable`, `idle`, `starting`, `running`,
`capturing`, `merging`) in a closure, beside the WebXR session and
the burst collector. That is enough for a page linked from nothing, with one
view and no document.

If the lab page outlives the experiment (a link from the app, a second view,
or state that must survive a reload), move the lab state into a small store,
as the production-code rule for app state asks. The session and the
collector are WebXR handles and per-capture scratch and stay out of it.

What closes it: the page is removed with the experiment, or the lab state
lives in a store.
