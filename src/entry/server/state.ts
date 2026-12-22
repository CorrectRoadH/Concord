// @concord-file
// @concord-implements docs/feature/local-data-engine/architecture.md#状态
import type * as EffectTypes from 'effect';
import { Clock, Context, Effect, Layer, Schedule, Stream, SubscriptionRef } from 'effect';
import { ConcordError } from '../../model/index.ts';
import type { WorkspaceProjection } from '../../model/index.ts';
import type { ServerState } from './protocol.ts';
const transitions: Readonly<Record<ServerState, readonly ServerState[]>> = {
  opening: ['opening', 'running', 'degraded', 'draining', 'blocked', 'stopping'],
  running: ['running', 'degraded', 'draining', 'blocked', 'stopping'],
  degraded: ['degraded', 'opening', 'running', 'draining', 'blocked', 'stopping'],
  draining: ['draining', 'opening', 'running', 'clearing', 'blocked', 'stopping'],
  clearing: ['clearing', 'opening', 'blocked', 'stopping'],
  blocked: ['blocked', 'stopping'], stopping: ['stopping'],
};

export interface WorkspaceEvent {
  readonly token: string;
  readonly state: ServerState;
  readonly sourceDigest: string | null;
  readonly workspace?: WorkspaceProjection;
  readonly projection?: WorkspaceProjection['projection'];
  readonly lastAttempt?: WorkspaceProjection['projection']['lastAttempt'];
  readonly error?: { readonly code: string; readonly message: string };
}
export class WorkspaceState extends Context.Service<WorkspaceState, {
  readonly value: SubscriptionRef.SubscriptionRef<WorkspaceEvent>;
  readonly transition: (state: ServerState, error?: WorkspaceEvent['error']) => Effect.Effect<void>;
  readonly accept: (workspace: WorkspaceProjection) => Effect.Effect<void>;
  readonly attempt: (attempt: NonNullable<WorkspaceEvent['lastAttempt']>) => Effect.Effect<void>;
  readonly reset: Effect.Effect<void>;
  readonly touch: Effect.Effect<void>;
  readonly expired: Effect.Effect<boolean>;
}>()('concord/server/WorkspaceState') {
  static layer(token: string) {
    return Layer.effect(WorkspaceState, Effect.gen(function*() {
      const value = yield* SubscriptionRef.make<WorkspaceEvent>({ token, sourceDigest: null, state: 'opening' });
      let lastRequest = yield* Clock.currentTimeMillis;
      return {
        value,
        transition: (state, error) => SubscriptionRef.update(value, prior => transitions[prior.state].includes(state) ? { ...prior, state, error } : prior),
        accept: workspace => SubscriptionRef.update(value, prior => ({ ...prior, sourceDigest: workspace.projection.sourceDigest, lastAttempt: workspace.projection.lastAttempt, workspace })),
        attempt: lastAttempt => SubscriptionRef.update(value, prior => ({ ...prior, lastAttempt })),
        reset: SubscriptionRef.update(value, prior => ({ ...prior, workspace: undefined, sourceDigest: null, lastAttempt: undefined })),
        touch: Clock.currentTimeMillis.pipe(Effect.tap(now => Effect.sync(() => { lastRequest = now; })), Effect.asVoid),
        expired: Clock.currentTimeMillis.pipe(Effect.map(now => now - lastRequest >= 600_000)),
      };
    }));
  }
}
export const serviceHeartbeat = Schedule.spaced('5 seconds');
export const compensationRefresh = Schedule.spaced('30 seconds');
/** A finished scan keeps its parse cache this long for follow-up edits before its process is retired. */
export const SCAN_PROCESS_IDLE_MS = 60_000;
/** Bounds staleness of inputs outside the source digest, such as adapter input roots. */
export const COMPENSATION_SCAN_LIMIT_MS = 600_000;

export { waitForServerHandshake } from './client.ts';

/** State changes always flow; each subscription retains its own last result identity. */
export function workspaceEvents(events: EffectTypes.Stream.Stream<WorkspaceEvent>): Stream.Stream<WorkspaceEvent> {
  return Stream.suspend(() => {
    let previous: string | undefined;
    return events.pipe(Stream.map(event => {
      const key = JSON.stringify([event.token, event.sourceDigest]);
      const { workspace, ...state } = event;
      const result = previous === key ? { ...state, ...(workspace ? { projection: workspace.projection } : {}) } : event;
      previous = key;
      return result;
    }));
  });
}
