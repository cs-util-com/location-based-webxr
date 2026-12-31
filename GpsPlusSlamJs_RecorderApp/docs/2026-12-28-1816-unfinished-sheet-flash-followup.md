# The sheet of incomplete zips flashes after "New Recording" - follow-up

- **What happens:** after a recording whose zip is complete, "New Recording" shows the sheet "1 recording needs a decision" for one or two frames, then the setup screen.
- **Seen:** in Chromium on a computer, by asking in every frame whether the sheet is visible, 100 to 170 ms after the tap. The same with and without `?positions=exact`.
- **Why:** the list is loaded once at Start, when the new recording is in it. The reset for the next recording keeps the cards of that load (`state/unfinished-sheet-slice.ts`) and only marks the list as unknown, so the sheet is drawn from the old cards until the new load answers.
- **Harm:** none to a recording. A person may be startled by it.
- **A fix to look at:** draw no sheet while the list is unknown and a load is running, and keep the hint "Checking for incomplete zips…", which is shown already. The block on Start must stay as it is.
- **Resolved:** the incomplete recordings are a page of the start screen now, not a sheet that opens by itself, and while a list is loaded again the start screen says "Checking for incomplete zips." instead of showing the old cards. The block on Start is as it was.
