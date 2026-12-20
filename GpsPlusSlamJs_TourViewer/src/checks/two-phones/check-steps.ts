/**
 * The steps of `two-phones-check.html` in order, every word each one shows,
 * and the choices it offers.
 *
 * Sidecar: `check-steps.ts.md`.
 */

export type StepId = "ready" | "setup" | "connect" | "count" | "lock" | "file";

export interface Step {
  readonly id: StepId;
  readonly title: string;
  readonly time: string;
  readonly todo: readonly string[];
  readonly trouble: readonly string[];
}

/** One choice: the value for the file and the words on the button. */
export interface Choice {
  readonly value: string;
  readonly label: string;
}

/** `offer` shows the first code, `answer` scans first. */
export const ROLES = [
  { value: "offer", label: "I show first" },
  { value: "answer", label: "I scan first" },
] as const satisfies readonly Choice[];

export const NETWORKS = [
  { value: "hotspot-here", label: "This phone's hotspot" },
  { value: "hotspot-there", label: "The other phone's hotspot" },
  { value: "wifi", label: "An ordinary Wi-Fi" },
] as const satisfies readonly Choice[];

export const CHANGES: readonly Choice[] = [
  { value: "none", label: "Nothing" },
  { value: "mobile-data-on", label: "Mobile data is on at the hotspot phone" },
  { value: "airplane-mode", label: "Airplane mode on the hotspot phone" },
  { value: "no-camera", label: "The camera is not allowed on one phone" },
  { value: "nearby-off", label: "Nearby devices is off for Chrome" },
  { value: "other", label: "Something else" },
];

export const CONNECT_QUESTION = {
  text: "What does the other phone say?",
  answers: ["The link is open", "It did not open", "I cannot tell"],
} as const;

export const PROBE_QUESTION = {
  text: "Did this phone ask you something just now?",
  answers: ["No", "Yes, and I allowed it", "Yes, and I refused"],
} as const;

/** How long to count, in minutes and milliseconds. */
export const COUNT_TIMES = [
  { ms: 30_000, label: "30 seconds" },
  { ms: 120_000, label: "2 minutes" },
  { ms: 600_000, label: "10 minutes" },
] as const;

export const LOCK_TIMES = [
  { ms: 10_000, label: "10 seconds" },
  { ms: 30_000, label: "30 seconds" },
  { ms: 60_000, label: "60 seconds" },
] as const;

export const STEPS: readonly Step[] = [
  {
    id: "ready",
    title: "Get this phone ready",
    time: "1 minute, with internet",
    todo: [
      "Open this page on both phones while they still have internet.",
      "Press the button on both and allow the camera. The camera only reads the other phone's code.",
      "Wait until it says Ready.",
    ],
    trouble: [
      "You refused the camera: tap the icon left of the page's address, then Permissions, and allow it. Without a camera you can still hand a code over as text in step 3.",
      "The page could not be kept: check the internet and press the button again. Until then do not close or reload the page.",
    ],
  },
  {
    id: "setup",
    title: "Join the two phones",
    time: "3 minutes",
    todo: [
      "On both phones: Settings, Apps, Chrome, Permissions: allow Nearby devices. Android does not ask for it and says nothing when it is missing.",
      "Then press Force stop on that Chrome page and open this page again. It works without internet now.",
      "On both phones: switch mobile data off.",
      "On one phone: switch the Wi-Fi hotspot on.",
      "On the other phone: join that hotspot. If it warns that there is no internet, stay connected.",
      "Choose below what is true for this phone.",
    ],
    trouble: [
      "There is no Nearby devices in the list: older Android versions do not have it. Go on.",
      "The phone leaves the hotspot by itself: join again and choose to stay connected, or forget other Wi-Fi networks nearby.",
    ],
  },
  {
    id: "connect",
    title: "Connect",
    time: "1 minute",
    todo: [],
    trouble: [
      "The camera does not read the code: make the other screen bright, hold the phones 20 to 30 cm apart and avoid reflections.",
      "No camera: open Hand the code over as text. Copy the code and send it to the other phone, for example with Quick Share.",
      "The link does not open: check in this order that both phones are on the same hotspot, that Nearby devices is allowed for Chrome on both, and that Chrome was stopped with Force stop after that. Then start over.",
      "It still does not open: swap who shows first, then swap who has the hotspot. Last, try both phones on an ordinary Wi-Fi.",
    ],
  },
  {
    id: "count",
    title: "Count messages",
    time: "30 seconds to 10 minutes",
    todo: [
      "Press a time on one phone only. The other phone joins by itself.",
      "Leave this page open on both phones until the time is over.",
      "Best once with the phones side by side, and once about 10 metres apart.",
    ],
    trouble: [
      "The link is broken: go back to step 3 and start over on both phones.",
    ],
  },
  {
    id: "lock",
    title: "Lock the screen",
    time: "2 minutes",
    todo: [
      "Press a time. Then lock this phone with its power button.",
      "Unlock it after about that time. The page then looks whether the link still works.",
      "Leave the other phone on and untouched.",
    ],
    trouble: [
      "The link is gone after the lock: that is a result too. Go back to step 3 and start over on both phones before the next time.",
    ],
  },
  {
    id: "file",
    title: "The results file",
    time: "10 seconds",
    todo: [
      "Press the button on both phones. Each phone has its own file.",
      "Send both files to the person who asked you for this check.",
    ],
    trouble: [
      "The share or save window closed too early: press the button again. The results stay on this phone.",
      "Sharing needs internet: switch mobile data on again first.",
    ],
  },
];
