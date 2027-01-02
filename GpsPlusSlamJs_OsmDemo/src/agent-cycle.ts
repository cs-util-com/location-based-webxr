/**
 * The agent cycle: a click in, a route out, and the wait made visible.
 *
 * WHY IT IS A MODULE RATHER THAN A CLOSURE IN `main.ts`. The same reason
 * `explain-cycle.ts` and `geo-event-cycle.ts` give — an action with a busy
 * state, a failure path and a "the answer is no" path cannot be unit-tested
 * inside the app shell, and all three of those paths are the ones users notice.
 *
 * WHY THE FEEDBACK MATTERS MORE HERE THAN THE ROUTE DOES. The root CLAUDE.md
 * requires an in-progress state and a settled one for any async UI action, and
 * this action inverts the usual intuition about which case is fast:
 *
 * > **"No route" is the SLOWEST reply, not the quickest.** The search cannot
 * > know that a destination is unreachable until its frontier is empty, so a
 * > mis-click on the far side of a wall costs the full expansion cap — and that
 * > is the common mis-click, not a rare one.
 *
 * So the reply that most needs a visible wait is exactly the one an
 * implementation is most likely to treat as a no-op, and silence there is
 * indistinguishable from a dead control.
 *
 * WHY A REFUSED ROUTE DOES NOT CLEAR THE DRAWN ONE. Same rule the geo-event
 * cycle follows: a search that could not be answered says nothing about the
 * answer already on screen. The agent may be part-way along a route it CAN
 * walk, and taking that away because a later click landed inside a building
 * would read as the agent giving up.
 *
 * @see agent-cycle.ts.md
 */

import type { LatLng } from "osm-h3";

import { clampOrder, MAX_ORDER_M } from "./route-order.js";
import type { RoutePoint } from "./agent-route.js";

/** The part of the worker client this needs; narrowed so tests can fake it. */
interface RouteWorker {
  call(
    kind: "planRoute",
    payload: {
      from: LatLng;
      to: LatLng;
      frameOrigin: LatLng;
      inventedRoofs?: boolean;
      seenFrom?: LatLng;
    },
  ): Promise<readonly RoutePoint[] | undefined>;
}

/** Where the agent is sent. */
export interface AgentOrder {
  readonly to: LatLng;
  /** Set when `to` is a spot on something solid: where it was seen from. */
  readonly seenFrom?: LatLng;
}

export interface AgentCycleOptions {
  readonly worker: RouteWorker;
  /**
   * Where the agent is standing, read at CLICK time.
   *
   * `undefined` before the first publish, when the demo has no position yet.
   * Planning from a missing start would either throw inside the worker or route
   * from the equator, so the click is dropped instead.
   */
  readonly agentAt: () => LatLng | undefined;
  /** Where the scene's ENU frame is anchored — what the route's heights mean. */
  readonly frameOrigin: () => LatLng;
  /**
   * Reflects the request's in-progress state.
   *
   * Not store state, for the same reason the geo-event cycle's is not: "a route
   * is being planned" is a property of this cycle rather than of the data, and
   * putting it in the store would make it persistable for no gain.
   */
  readonly setBusy: (busy: boolean) => void;
  /** Draws the route. Called only when there is one to draw. */
  readonly showRoute: (route: readonly RoutePoint[]) => void;
  /** The user-visible error channel, for a refusal or a failure. */
  readonly report: (message: string) => void;
  /**
   * Whether the drawn city has invented roofs, read at click time, so the
   * route's obstacle index takes the same heights. Omitted sends none, which
   * the worker reads as `true`.
   */
  readonly inventedRoofs?: () => boolean;
}

/** `Error` messages when we have one, the value's text when we do not. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Builds the "send the agent there" action.
 *
 * The returned function never rejects. Its caller is a pointer handler, so a
 * rejection would be unhandled — and the failure has already been reported
 * through `report` by the time it would have propagated.
 *
 * `signal` is aborted when a newer order supersedes this one (`latestOnly`). The
 * search is synchronous inside the worker and cannot be stopped, so its answer
 * still comes: a superseded run then draws and reports nothing, and leaves the
 * wait on for the order that replaces it.
 */
export function createAgentCycle(
  options: AgentCycleOptions,
): (order: AgentOrder, signal: AbortSignal) => Promise<void> {
  const { worker, agentAt, frameOrigin, setBusy, showRoute, report } = options;

  return async (order: AgentOrder, signal: AbortSignal): Promise<void> => {
    const from = agentAt();
    if (from === undefined) {
      // A superseded order may have left the wait on for this one.
      setBusy(false);
      return;
    }
    // CLAMPED BEFORE DISPATCH. A* reaches ~374-529 m of open ground
    // inside its expansion cap while the drawn scene is 2 400 m across, so a far
    // click used to come back `undefined` and be reported as "cannot reach that
    // spot" — untrue, and the most confident thing the demo said. Walking as far
    // as it can is what the click meant.
    //
    // HERE rather than in the worker, because clamping SHRINKS the search: the
    // search runs synchronously and its cap doubles as a publish-latency bound
    // (`worker/protocol.ts`), so the fix must not make the search bigger.
    const { to, clamped } = clampOrder(from, order.to);
    // A shortened order ends short of the building, so it has no foot to find.
    const seenFrom = clamped ? undefined : order.seenFrom;
    // CAPTURED AT DISPATCH, all three. The frame decides what the returned
    // heights mean, and reading it again on arrival would describe the route in
    // whatever frame the scene had been re-anchored to while the search ran.
    const origin = frameOrigin();
    const roofs = options.inventedRoofs?.();

    setBusy(true);
    let route: readonly RoutePoint[] | undefined;
    try {
      route = await worker.call("planRoute", {
        from,
        to,
        frameOrigin: origin,
        ...(roofs === undefined ? {} : { inventedRoofs: roofs }),
        ...(seenFrom === undefined ? {} : { seenFrom }),
      });
    } catch (error) {
      // A SUPERSEDED FAILURE IS SILENT. Its replacement is next, and
      // an error toast for a click the user has overridden reads as the current
      // click having failed.
      if (!signal.aborted) report(`route failed: ${messageOf(error)}`);
      return;
    } finally {
      // IN A `finally`, so the control comes back on every path — but only for
      // an order that is still the newest. A busy flag left stuck on a
      // rejection is a demo that looks permanently mid-request; a busy flag
      // cleared by a superseded run is a wait that visibly ends and restarts
      // while the user is still waiting for one answer.
      if (!signal.aborted) setBusy(false);
    }

    if (signal.aborted) return;

    if (route === undefined) {
      // SURFACED, NOT SWALLOWED. `undefined` merges "nowhere to go" with "the
      // search gave up", deliberately — a UI has nothing to do with the
      // difference — but it must still say something, or the slowest reply in
      // the demo is also its most silent one.
      report("no route: the agent cannot reach that spot");
      return;
    }
    // SAID OUT LOUD (DEC-R3). A silently shortened order looks like the click
    // was ignored — the agent stops somewhere the user did not point at, with no
    // explanation. Reported AFTER the route is drawn so the message describes
    // something already on screen.
    showRoute(route);
    if (clamped) {
      report(`too far — walking as far as it can (${MAX_ORDER_M} m)`);
    }
  };
}
