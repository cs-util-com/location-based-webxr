// The page: the recording screen with the text in a band or in speech bubbles.
import { LINES } from "./play.js";
import { openRecorder } from "./recorder.js";
import { createTextView } from "./text-view.js";

openRecorder({ lines: LINES, createTextView });
