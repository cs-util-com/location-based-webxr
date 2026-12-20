/**
 * Asks for an address of the local network once, the way a page may. A
 * phone that guards its local network then shows its question, or the
 * browser's answer tells that the way is blocked.
 *
 * Sidecar: `local-network-probe.ts.md`.
 */

export interface ProbeResult {
  readonly address: string;
  /** "answered", or the browser's words when nothing came back. */
  readonly outcome: string;
  readonly ms: number;
  /** What the browser says about the permission, by its name. */
  readonly permissions: Readonly<Record<string, string>>;
}

/** Long enough for a person to read and answer a question. */
const GIVE_UP_MS = 20_000;
/** Browsers differ in the name. */
const PERMISSIONS = ["local-network-access", "local-network"] as const;

async function permissionStates(): Promise<Record<string, string>> {
  const states: Record<string, string> = {};
  for (const name of PERMISSIONS) {
    try {
      const { state } = await navigator.permissions.query({
        name: name as PermissionName,
      });
      states[name] = state;
    } catch {
      states[name] = "unknown to this browser";
    }
  }
  return states;
}

export async function probeLocalNetwork(address: string): Promise<ProbeResult> {
  const start = performance.now();
  const options = {
    mode: "no-cors",
    cache: "no-store",
    signal: AbortSignal.timeout(GIVE_UP_MS),
    // Without it a secure page may not ask an unsecured address at all.
    targetAddressSpace: "local",
  } as RequestInit;
  const outcome = await fetch(`http://${address}/`, options).then(
    () => "answered",
    (error: unknown) => String(error),
  );
  return {
    address,
    outcome,
    ms: Math.round(performance.now() - start),
    permissions: await permissionStates(),
  };
}
