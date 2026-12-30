// 跨进程保证：服务与 IPC——恢复必须等 HTTP 订阅关闭，服务关闭失败时保留工作区和清理凭据。
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { get } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { Effect, Exit, Scope } from 'effect';
import { acquireSharedViewFixture } from '../support/shared-view-fixture.ts';
import { fetchFresh, parseWorkspaceProjection } from '../support/support.ts';
import { tmpdir } from '../support/temporary.ts';

// @feature docs/engineering/testing/architecture.md#共享服务
test('failed final view fixture releases retain existing roots in the outer cleanup receipt', async () => {
  const diagnostic = mkdtempSync(join(tmpdir(), 'concord-view-retention-test-'));
  const receipt = join(diagnostic, 'retained.txt');
  const previousReceipt = process.env.CONCORD_TEST_RETAIN_FILE;
  process.env.CONCORD_TEST_RETAIN_FILE = receipt;
  try {
    const scope = Effect.runSync(Scope.make());
    const shared = await Effect.runPromise(acquireSharedViewFixture().pipe(Scope.provide(scope)));
    const closeShared = shared.server.close.bind(shared.server);
    shared.server.close = async () => { throw new Error('unconfirmed shared service close'); };
    try {
      await assert.rejects(Effect.runPromise(Scope.close(scope, Exit.void)));
      assert.equal(existsSync(shared.root), true, 'failed final service release preserves the worktree');
      assert.ok(readFileSync(receipt, 'utf8').split('\n').includes(shared.root), 'outer cleanup must receive the retained shared root');
    } finally {
      await closeShared();
      shared.repository.close();
    }
  } finally {
    if (previousReceipt === undefined) delete process.env.CONCORD_TEST_RETAIN_FILE;
    else process.env.CONCORD_TEST_RETAIN_FILE = previousReceipt;
    rmSync(diagnostic, { recursive: true, force: true });
  }
});

// @feature docs/engineering/testing/architecture.md#共享服务
test('another view case waits for context and connection closure, and clean restores still publish a fresh frozen-source projection', () => Effect.runPromise(Effect.scoped(Effect.gen(function*() {
  const fixture = yield* acquireSharedViewFixture();
  yield* Effect.tryPromise(async () => {
    const url = new URL('/api/workspace', fixture.server.address);
    const initial = parseWorkspaceProjection(await (await fetchFresh(url)).text())!;
    const request = get(new URL('/api/events', fixture.server.address), { agent: false });
    const [response] = await once(request, 'response');
    assert.equal(response.statusCode, 200);
    response.resume();
    const subscriptionClosed = once(response, 'close');
    let release!: () => void;
    let entered!: () => void;
    const enteredClose = new Promise<void>(resolve => { entered = resolve; });
    const closed = new Promise<void>(resolve => { release = resolve; });
    const path = join(fixture.root, 'docs/extra.md');
    let finishing: Promise<void> | undefined;
    let restoring: Promise<void> | undefined;
    try {
      writeFileSync(path, '# Last case still owns this file\n');
      finishing = fixture.finishAttempt(async () => {
        entered(); await closed;
        response.destroy();
        await subscriptionClosed;
      });
      await enteredClose;
      restoring = fixture.restore();
      // The synchronous probe runs after restore's first suspension, without elapsed-time waits.
      await Promise.resolve();
      assert.equal(existsSync(path), true, 'restoration cannot mutate files while context close is pending');
      release();
      await finishing;
      assert.equal(response.destroyed, true, 'the real HTTP subscription has closed');
      await restoring;
      assert.equal(existsSync(path), false);
      const after = parseWorkspaceProjection(await (await fetchFresh(url)).text())!;
      assert.equal(after.projection.sourceDigest, initial.projection.sourceDigest);
      await fixture.restore();
      const clean = parseWorkspaceProjection(await (await fetchFresh(url)).text())!;
      assert.ok(Date.parse(clean.projection.builtFrom) > Date.parse(after.projection.builtFrom), 'a clean repository still refreshes');
      assert.equal(clean.projection.sourceDigest, initial.projection.sourceDigest);
      const failure = new Error('context close was not confirmed');
      await assert.rejects(fixture.finishAttempt(() => Promise.reject(failure)), cause => cause === failure);
      writeFileSync(path, 'retained for cleanup failure');
      await assert.rejects((fixture.restore()), cause => cause === failure);
      await assert.rejects(fixture.finishAttempt(async () => (await Promise.resolve())), cause => cause === failure);
      await assert.rejects((fixture.restore()), cause => cause === failure);
      assert.equal(readFileSync(path, 'utf8'), 'retained for cleanup failure');
    } finally {
      release();
      response.destroy();
      request.destroy();
      await Promise.allSettled([subscriptionClosed, finishing, restoring]);
    }
  });
}))));
