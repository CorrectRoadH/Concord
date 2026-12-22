// @concord-file
// @concord-implements docs/feature/local-data-engine/architecture.md#状态
import { Clock, Deferred, Effect, Fiber, Queue, Schema, Schedule, Semaphore, Stream, SubscriptionRef } from 'effect';
import { ConcordError, cacheClearFailure, failure, decodeWorkspaceProjectionCandidate, type WorkspaceProjection, type WorkspaceProjectionCandidate } from '../../model/index.ts';
import type { WorkspaceProjectionContext } from '../../model/index.ts';
import { WorkspaceState, COMPENSATION_SCAN_LIMIT_MS, SCAN_PROCESS_IDLE_MS, compensationRefresh, serviceHeartbeat } from './state.ts';
import type { Computation } from './computation.ts';

export interface RuntimePorts {
  readonly verify: Effect.Effect<void, unknown>;
  readonly health?: Effect.Effect<void, unknown>;
  readonly sourceDigest: Effect.Effect<string, unknown>;
  readonly context: Effect.Effect<WorkspaceProjectionContext, unknown>;
  readonly ready: (context: WorkspaceProjectionContext) => Effect.Effect<void, unknown>;
  readonly restore: (context: WorkspaceProjectionContext) => Effect.Effect<WorkspaceProjection, unknown>;
  readonly skipStartupProjection?: boolean;
  readonly persist: (context: WorkspaceProjectionContext, candidate?: WorkspaceProjectionCandidate, error?: ConcordError, attempt?: WorkspaceProjection['projection']['lastAttempt']) => Effect.Effect<void, unknown>;
  readonly compute: (operation: Computation) => Effect.Effect<unknown, unknown>;
  /** Releases the memory of a finished scan; the next background computation starts a new process. */
  readonly retireScan?: Effect.Effect<void, unknown>;
  readonly open: Effect.Effect<void, unknown>;
  readonly close: Effect.Effect<void, unknown>;
  readonly beforeClear?: Effect.Effect<void, unknown>;
  readonly clear: Effect.Effect<unknown, unknown>;
  readonly foregroundPending?: () => number;
  /** Client cache writes are projection inputs that the source digest cannot observe. */
  readonly cacheRevision?: () => number;
  readonly cachePermit?: Semaphore.Semaphore;
  readonly exists: Effect.Effect<boolean, unknown>;
  readonly reconcile?: (candidate: WorkspaceProjectionCandidate) => Effect.Effect<boolean, unknown>;
}
const namedFailure = (cause: unknown) => {
  const decoded = Schema.decodeUnknownExit(Schema.Struct({ code: Schema.String, message: Schema.String }))(cause);
  return decoded._tag === 'Success' ? new ConcordError(decoded.value.code, decoded.value.message) : failure(cause);
};

/** Production scheduling uses the same Clock-driven state machine as tests. */
export const makeWorkspaceService = Effect.fn('makeWorkspaceService')(function*(ports: RuntimePorts) {
  const state = yield* WorkspaceState;
  const serviceScope = yield* Effect.scope;
  const stopped = yield* Deferred.make<void>();
  const invalidations = yield* Queue.sliding<void>(1);
  const maintenance = yield* Semaphore.make(1);
  let operations = 0, foreground = 0;
  const nativeOwnership = ports.cachePermit ?? (yield* Semaphore.make(1));
  let operationIdle = yield* Deferred.make<void>();
  yield* Deferred.succeed(operationIdle, undefined);
  const operationsDrained = Effect.suspend(() => Deferred.await(operationIdle));
  let stopping = false, connections = 0, lastInvalidation = -Infinity, firstInvalidation = -Infinity;
  let pending = false, refreshing = false, scanRequired = false, scannedRevision = 0, lastScan = -Infinity, scanEnded: number | undefined;
  let identity: string | undefined;
  const synchronizeIdentity = (context: WorkspaceProjectionContext) => Effect.gen(function*() {
    if (identity === context.identity) return;
    identity = context.identity;
    yield* state.reset;
  });
  const current = Effect.gen(function*() {
    const context = yield* ports.context;
    if (identity !== context.identity) { yield* synchronizeIdentity(context); yield* request; }
    return yield* SubscriptionRef.get(state.value);
  });
  const request = Effect.suspend(() => {
    if (stopping) return Effect.void;
    pending = true;
    scanRequired = true;
    return Queue.offer(invalidations, undefined).pipe(Effect.asVoid);
  });
  /** Finds missed watch events; unlike a request, it may keep an unchanged result. */
  const compensate = Effect.suspend(() => {
    if (stopping || pending || refreshing) return Effect.void;
    pending = true;
    return Queue.offer(invalidations, undefined).pipe(Effect.asVoid);
  });
  const invalidate = Effect.gen(function*() {
    const now = yield* Clock.currentTimeMillis;
    if (!Number.isFinite(firstInvalidation)) firstInvalidation = now;
    lastInvalidation = now;
    yield* request;
  });
  const fail = (cause: unknown) => {
    const error = namedFailure(cause);
    return state.transition(['CleanupFailed', 'UnsafePath', 'ServerLockUnavailable'].includes(error.code) ? 'blocked' : 'degraded', { code: error.code, message: error.message });
  };
  const discard = (context: WorkspaceProjectionContext, changedPaths: readonly string[]) => Effect.gen(function*() {
    yield* synchronizeIdentity(context);
    const attempt = { at: new Date(yield* Clock.currentTimeMillis).toISOString(), complete: false, changedPaths };
    yield* nativeOwnership.withPermit(ports.persist(context, undefined, undefined, attempt));
    yield* nativeOwnership.withPermit(ports.restore(context)).pipe(Effect.flatMap(state.accept), Effect.catch(cause => namedFailure(cause).code === 'WorkspaceProjectionPending' ? Effect.void : Effect.fail(cause)));
    yield* state.attempt(attempt);
    yield* Effect.forkIn(Effect.sleep('1 second').pipe(Effect.andThen(request)), serviceScope);
  });
  const refresh = (required: boolean) => Effect.gen(function*() {
    const status = yield* SubscriptionRef.get(state.value);
    if (stopping || status.state === 'blocked') return;
    yield* ports.verify;
    const context = yield* ports.context;
    yield* synchronizeIdentity(context);
    yield* ports.ready(context);
    const sourceDigest = yield* ports.sourceDigest;
    const accepted = yield* SubscriptionRef.get(state.value);
    const started = yield* Clock.currentTimeMillis;
    const revision = ports.cacheRevision?.() ?? 0;
    if (!required && revision === scannedRevision && accepted.state === 'running' && !accepted.error && accepted.sourceDigest === sourceDigest && started - lastScan < COMPENSATION_SCAN_LIMIT_MS) return;
    const value = yield* ports.compute({ kind: 'scan' }).pipe(Effect.ensuring(Clock.currentTimeMillis.pipe(Effect.tap(now => Effect.sync(() => { scanEnded = now; })))));
    const candidate = yield* Effect.try({ try: () => decodeWorkspaceProjectionCandidate(value), catch: failure });
    if (ports.reconcile && (yield* ports.reconcile(candidate))) yield* request;
    yield* ports.verify;
    const after = yield* ports.context;
    if (after.identity !== context.identity) { yield* synchronizeIdentity(after); yield* request; return; }
    yield* ports.ready(context);
    if (stopping) return;
    if (candidate.sourceDigest === undefined) { yield* discard(context, candidate.changedPaths); return; }
    if (candidate.sourceDigest !== sourceDigest || (yield* ports.sourceDigest) !== sourceDigest) { yield* discard(context, ['.']); return; }
    yield* nativeOwnership.withPermit(ports.persist(context, candidate));
    yield* state.accept(yield* nativeOwnership.withPermit(ports.restore(context)));
    yield* state.transition('running');
    lastScan = started; scannedRevision = revision;
  }).pipe(Effect.catch(cause => Effect.gen(function*() {
    const error = namedFailure(cause);
    if (stopping) return;
    if (error.code === 'RepositoryBusy') { yield* Effect.forkIn(Effect.sleep('100 millis').pipe(Effect.andThen(request)), serviceScope); return; }
    if (error.code === 'SourceChanged') {
      const context = yield* Effect.result(ports.context);
      if (context._tag === 'Success') yield* discard(context.success, ['.']);
      else yield* Effect.forkIn(Effect.sleep('1 second').pipe(Effect.andThen(request)), serviceScope);
      return;
    }
    const context = yield* Effect.result(ports.context);
    if (context._tag === 'Success') {
      yield* synchronizeIdentity(context.success);
      yield* nativeOwnership.withPermit(ports.persist(context.success, undefined, error)).pipe(Effect.ignore);
      yield* nativeOwnership.withPermit(ports.restore(context.success)).pipe(Effect.flatMap(state.accept), Effect.ignore);
    }
    const prior = yield* SubscriptionRef.get(state.value);
    if (error.code === 'CleanupFailed') yield* state.transition('blocked', { code: error.code, message: error.message });
    else yield* state.transition('degraded', prior.state === 'degraded' && prior.error ? prior.error : { code: error.code, message: error.message });
  })));
  const stop = Effect.suspend(() => {
    if (stopping) return Effect.void;
    stopping = true;
    return state.transition('stopping').pipe(Effect.andThen(Deferred.succeed(stopped, undefined)), Effect.asVoid);
  });
  // Count before acquiring the permit, so queued foreground work also prevents reclamation.
  const foregroundRequest = <A, E, R>(operation: Effect.Effect<A, E, R>) => Effect.scoped(Effect.acquireRelease(
    Effect.sync(() => { foreground++; }),
    () => Effect.sync(() => { foreground--; }),
  ).pipe(Effect.andThen(operation)));
  const maintain = <A, E, R>(operation: Effect.Effect<A, E, R>, business = false, client = true) => maintenance.withPermit(Effect.gen(function*() {
    yield* ports.verify;
    const current = yield* SubscriptionRef.get(state.value);
    if (business && current.error) return yield* Effect.fail(new ConcordError(current.error.code, current.error.message));
    if (!(business ? ['running'] : ['running', 'degraded', 'blocked']).includes(current.state)) return yield* Effect.fail(new ConcordError('WorkspaceServerBusy', `Service is ${current.state}`));
    // Background refresh is not client activity and cannot postpone idle exit.
    if (client) yield* state.touch;
    return yield* operation;
  }));
  const operate = <A, E, R>(operation: Effect.Effect<A, E, R>, business = true, client = true) => Effect.scoped(maintain(Effect.acquireRelease(Effect.gen(function*() {
    if (operations === 0) operationIdle = yield* Deferred.make<void>();
    operations++;
  }), () => Effect.suspend(() => {
    operations--;
    return operations === 0 ? Deferred.succeed(operationIdle, undefined).pipe(Effect.asVoid) : Effect.void;
  })), business, client).pipe(Effect.andThen(operation)));
  const startup = Effect.gen(function*() {
    yield* ports.open;
    const context = yield* ports.context;
    yield* synchronizeIdentity(context);
    if (!ports.skipStartupProjection) yield* nativeOwnership.withPermit(ports.restore(context)).pipe(Effect.flatMap(state.accept), Effect.catch(cause => namedFailure(cause).code === 'WorkspaceProjectionPending' ? Effect.void : Effect.fail(cause)));
    yield* state.transition('running');
  }).pipe(Effect.catch(fail), Effect.andThen(request));
  const startupFiber = yield* Effect.forkScoped(startup);
  // Watchers can invalidate before opening completes. Keep their queued work
  // until admission is ready instead of terminating the refresh loop as busy.
  const refreshFiber = yield* Effect.forkScoped(Fiber.join(startupFiber).pipe(Effect.andThen(Effect.forever(Effect.gen(function*() {
    yield* Queue.take(invalidations);
    while (Number.isFinite(firstInvalidation)) {
      const now = yield* Clock.currentTimeMillis;
      const delay = Math.min(lastInvalidation + 250, firstInvalidation + 2000) - now;
      if (delay <= 0) break;
      yield* Effect.sleep(delay);
    }
    firstInvalidation = -Infinity;
    yield* Queue.clear(invalidations);
    pending = false;
    const required = scanRequired;
    scanRequired = false;
    refreshing = true;
    yield* operate(refresh(required), false, false).pipe(Effect.ensuring(Effect.sync(() => { refreshing = false; })));
  })))));
  yield* Effect.forkScoped(Effect.repeat(compensate, compensationRefresh).pipe(Effect.delay('30 seconds')));
  yield* Effect.forkScoped(Effect.repeat(maintenance.withPermit(Effect.gen(function*() {
    const current = yield* SubscriptionRef.get(state.value);
    if (current.state === 'running' && ports.health) {
      const health = yield* Effect.result(ports.health);
      if (health._tag === 'Failure') { yield* operationsDrained; yield* ports.close; yield* fail(health.failure); yield* request; }
      return;
    }
    if (current.state !== 'degraded' || !current.error || !['HawdbUnavailable', 'HawdbBusy', 'HawdbClosed'].includes(current.error.code)) return;
    yield* ports.verify;
    yield* ports.open;
    yield* state.transition('running', current.error);
    yield* request;
  })).pipe(Effect.ignore), Schedule.spaced('1 second')));
  yield* Effect.forkScoped(Effect.repeat(Effect.gen(function*() {
    const valid = yield* Effect.result(ports.verify);
    if (valid._tag === 'Failure' || !(yield* ports.exists) || connections === 0 && foreground === 0 && (yield* state.expired)) yield* stop;
  }).pipe(Effect.catch(() => stop)), serviceHeartbeat));
  // Digest checks must not extend the scan process: they run every thirty seconds.
  yield* Effect.forkScoped(Effect.repeat(Effect.gen(function*() {
    if (!ports.retireScan || refreshing || stopping || scanEnded === undefined || (yield* Clock.currentTimeMillis) - scanEnded < SCAN_PROCESS_IDLE_MS) return;
    scanEnded = undefined;
    yield* ports.retireScan;
  }).pipe(Effect.catch(fail)), serviceHeartbeat));
  const clear = maintenance.withPermit(Effect.gen(function*() {
    yield* ports.verify;
    const before = yield* SubscriptionRef.get(state.value);
    if (before.state === 'blocked') return yield* Effect.fail(new ConcordError(before.error?.code ?? 'CleanupFailed', before.error?.message ?? 'Restart the blocked service before clearing'));
    yield* state.transition('draining');
    yield* operationsDrained;
    yield* ports.beforeClear ?? ports.close;
    yield* ports.verify;
    yield* state.transition('clearing');
    const outcome = yield* ports.clear.pipe(Effect.mapError(namedFailure));
    yield* state.reset;
    yield* state.transition('opening');
    yield* ports.open;
    yield* state.transition('running');
    yield* request;
    return outcome;
  }).pipe(
    Effect.mapError(cacheClearFailure),
    Effect.tapError(cause => { const error = namedFailure(cause); return state.transition('blocked', { code: error.code, message: error.message }); }),
  ));
  yield* Effect.addFinalizer(() => stop.pipe(Effect.andThen(Fiber.interrupt(refreshFiber)), Effect.andThen(ports.close), Effect.orDie));
  return { state, current, stopped: Deferred.await(stopped), stop, request, invalidate, clear,
    maintain: <A, E, R>(operation: Effect.Effect<A, E, R>) => foregroundRequest(maintain(operation)),
    operate: <A, E, R>(operation: Effect.Effect<A, E, R>) => foregroundRequest(operate(operation)),
    drain: maintenance.withPermit(operationsDrained),
    connect: Effect.acquireRelease(Effect.sync(() => { connections++; }), () => Effect.sync(() => { connections--; })),
    execute: (operation: Computation) => foregroundRequest(maintain(ports.compute(operation), true)),
  };
});
