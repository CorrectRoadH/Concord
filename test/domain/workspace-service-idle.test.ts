import assert from 'node:assert/strict';
import test from 'node:test';
import { Deferred, Effect, Fiber, SubscriptionRef } from 'effect';
import { TestClock } from 'effect/testing';
import { makeWorkspaceService } from '../../src/entry/server/service.ts';
import { ports, projection, record, stateLayer } from '../support/workspace-service-fixture.ts';

// @feature docs/feature/local-data-engine/README.md
test('idle service time preserves its computation resources until explicit stop', async () => {
  let closes = 0, opens = 0;
  await Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const service = yield* makeWorkspaceService(ports({
      open: Effect.sync(() => { opens++; }), close: Effect.sync(() => { closes++; }),
    }));
    yield* TestClock.adjust('2 minutes');
    assert.equal(closes, 0, 'elapsed idle time cannot close live resources');
    assert.equal(opens, 1, 'only initial startup opens resources');
    yield* service.stop;
  })).pipe(Effect.provide(stateLayer)));
  assert.equal(closes, 1, 'leaving the stopped service scope closes the resources');
});

// @feature docs/feature/local-data-engine/README.md
test('a foreground read finishes while a background scan remains blocked', () => Effect.runPromise(Effect.scoped(Effect.gen(function*() {
  const scanning = yield* Deferred.make<void>();
  const service = yield* makeWorkspaceService(ports({
    compute: operation => operation.kind === 'scan' ? Deferred.succeed(scanning, undefined).pipe(Effect.andThen(Effect.never)) : Effect.succeed('foreground'),
  }));
  yield* Deferred.await(scanning);
  const read = yield* service.execute({ kind: 'source-digest' }).pipe(Effect.forkScoped);
  yield* TestClock.adjust(0);
  assert.ok(read.pollUnsafe(), 'foreground read must finish while the background scan remains blocked');
  assert.equal(yield* Fiber.join(read), 'foreground');
  yield* service.stop;
})).pipe(Effect.provide(stateLayer))));

// @feature docs/feature/local-data-engine/architecture.md#退出
test('background refresh does not postpone idle exit', () => Effect.runPromise(Effect.scoped(Effect.gen(function*() {
  const service = yield* makeWorkspaceService(ports());
  yield* TestClock.adjust('9 minutes');
  assert.equal((yield* SubscriptionRef.get(service.state.value)).state, 'running');
  yield* TestClock.adjust('2 minutes');
  assert.equal((yield* SubscriptionRef.get(service.state.value)).state, 'stopping');
})).pipe(Effect.provide(stateLayer))));

// @feature docs/feature/local-data-engine/architecture.md#刷新与推送
test('compensation rescans only changed sources, client cache writes or an expired result', () => Effect.runPromise(Effect.scoped(Effect.gen(function*() {
  let scans = 0, revision = 0, sourceDigest = record.sourceDigest;
  const service = yield* makeWorkspaceService(ports({
    sourceDigest: Effect.sync(() => sourceDigest), cacheRevision: () => revision,
    compute: () => Effect.sync(() => { scans++; return { ...record, sourceDigest }; }),
    restore: () => Effect.sync(() => ({ ...projection, projection: { ...projection.projection, sourceDigest } })),
  }));
  yield* Effect.forkScoped(Effect.scoped(service.connect.pipe(Effect.andThen(Effect.never))));
  yield* TestClock.adjust('5 minutes');
  assert.equal(scans, 1, 'unchanged sources keep the startup result');
  sourceDigest = 'changed-sources';
  yield* TestClock.adjust('30 seconds');
  assert.equal(scans, 2, 'a missed source change is found');
  revision++;
  yield* TestClock.adjust('30 seconds');
  assert.equal(scans, 3, 'a client cache write is found');
  yield* TestClock.adjust('9 minutes');
  assert.equal(scans, 3);
  yield* TestClock.adjust('90 seconds');
  assert.equal(scans, 4, 'inputs outside the digest are observed within the limit');
  yield* service.request;
  yield* TestClock.adjust(0);
  assert.equal(scans, 5, 'an explicit refresh always scans');
  yield* service.stop;
})).pipe(Effect.provide(stateLayer))));

// @feature docs/feature/local-data-engine/architecture.md#刷新与推送
test('compensation does not queue behind a scan longer than its interval', () => Effect.runPromise(Effect.scoped(Effect.gen(function*() {
  let scans = 0;
  const service = yield* makeWorkspaceService(ports({ compute: () => Effect.sync(() => { scans++; }).pipe(Effect.andThen(Effect.sleep('100 seconds')), Effect.as(record)) }));
  yield* TestClock.adjust('4 minutes');
  assert.equal(scans, 1);
  yield* service.stop;
})).pipe(Effect.provide(stateLayer))));

// @feature docs/feature/local-data-engine/architecture.md#进程与资源
test('the scan process is retired once after a minute without scans despite digest checks', () => Effect.runPromise(Effect.scoped(Effect.gen(function*() {
  let retired = 0;
  const service = yield* makeWorkspaceService(ports({ retireScan: Effect.sync(() => { retired++; }) }));
  yield* Effect.forkScoped(Effect.scoped(service.connect.pipe(Effect.andThen(Effect.never))));
  yield* TestClock.adjust('55 seconds');
  yield* service.request;
  yield* TestClock.adjust('55 seconds');
  assert.equal(retired, 0, 'a new scan keeps the process warm');
  yield* TestClock.adjust('10 seconds');
  assert.equal(retired, 1);
  yield* TestClock.adjust('3 minutes');
  assert.equal(retired, 1, 'digest checks do not count as scans');
  yield* service.stop;
})).pipe(Effect.provide(stateLayer))));
