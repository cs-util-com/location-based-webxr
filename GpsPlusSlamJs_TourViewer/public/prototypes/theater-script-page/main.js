// The page: the recording screen of the theater, its text a page of the script.
import { openRecorder } from "../theater-record-with-text/recorder.js";
import { LINES } from "./play.js";
import { createScriptView } from "./script-view.js";

/** The heads of the drawn figures stand below the page of the script. */
const PITCH = 0.08;

openRecorder({ lines: LINES, createTextView: createScriptView, pitches: { a: PITCH, b: PITCH }, canCutIn: true });
