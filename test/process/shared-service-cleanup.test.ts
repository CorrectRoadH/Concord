// 跨进程保证：进程终止与信号——失败、取消与 Scope 关闭确认 PID 和 socket 回收，清理未确认时保留消费者。
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { Cause, Deferred, Effect, type Exit } from 'effect';
import { ViewServerStartupFailed } from '../support/view-server.ts';
import { acquireSharedWorkspace, type SharedWorkspace } from '../support/shared-service.ts';
import { syncBuiltinMocks } from '../support/builtin-mocks.ts';
import { command } from '../support/workspace-server-fixture.ts';

function assertExited(pid: number): void {
  try {
    process.kill(pid, 0);
    if (process.platform === 'linux') {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      assert.match(stat.slice(stat.lastIndexOf(')') + 2), /^[ZX] /u, `service ${pid} must have exited: ${stat}`);
      return;
    }
  } catch (cause) {
    if (['ESRCH', 'ENOENT'].includes((cause as NodeJS.ErrnoException).code ?? '')) return;
    throw cause;
  }
  assert.fail(`service ${pid} is still running`);
}

function assertRemoved(workspace: SharedWorkspace, instance: SharedWorkspace['instance']): void {
  assert.equal(existsSync(workspace.root), false, 'consumer is deleted only after its service exits');
  assert.equal(existsSync(instance.socket.path), false, 'the external RPC socket is removed');
  assert.ok(workspace.pid);
  assertExited(workspace.pid);
  assertExited(instance.pid);
}

for (const outcome of ['failure', 'cancellation'] as const) {
  // @feature docs/engineering/testing/architecture.md#共享服务
  test(`shared service ${outcome} closes the service before returning while its owning Scope is still open`, () => Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const workspace = yield* acquireSharedWorkspace();
    const instance = workspace.instance;
    const entered = yield* Deferred.make<void>();
    const controller = new AbortController();
    const intended = new Error('intentional case failure');
    let rpcReleased = false;
    yield* Effect.tryPromise(async () => {
      const running = workspace.run(async current => {
        if (outcome === 'failure') throw intended;
        return current.connection(peer => Effect.gen(function*() {
          assert.equal(peer.hello.token, instance.token);
          yield* Effect.addFinalizer(() => Effect.sync(() => { rpcReleased = true; }));
          yield* Deferred.succeed(entered, undefined);
          yield* Effect.never;
        }));
      }, controller.signal);
      const rejected = assert.rejects(running, cause => outcome !== 'failure' || cause === intended);
      if (outcome === 'cancellation') {
        await Effect.runPromise(Deferred.await(entered));
        controller.abort(new Error('intentional case cancellation'));
      }
      await rejected;
      assert.equal(rpcReleased, outcome === 'cancellation');
      assertRemoved(workspace, instance);
      await assert.rejects(workspace.run(async () => assert.fail('closed service must not admit another case')));
    });
  }))));
}

for (const outcome of ['failure', 'cancellation'] as const) {
  // @feature docs/engineering/testing/architecture.md#共享服务
  test(`shared service startup ${outcome} removes the consumer after confirmed cleanup`, () => Effect.runPromise(Effect.gen(function*() {
    const controller = new AbortController();
    let startupPid: number | undefined;
    const original = childProcess.spawn;
    const probe = mock.method(childProcess, 'spawn', function(...args: unknown[]) {
      const child = Reflect.apply(original, childProcess, args) as childProcess.ChildProcess;
      if (child.spawnargs.includes('server') && child.spawnargs.includes('run')) {
        startupPid = child.pid;
        if (outcome === 'failure') child.kill('SIGTERM');
        if (outcome === 'cancellation') controller.abort(new Error('cancel during startup'));
      }
      return child;
    });
    syncBuiltinMocks();
    let exit: Exit.Exit<SharedWorkspace, unknown>;
    try {
      exit = yield* Effect.exit(Effect.scoped(acquireSharedWorkspace(controller.signal)));
    } finally {
      probe.mock.restore();
      syncBuiltinMocks();
    }
    assert.equal(exit._tag, 'Failure');
    if (exit._tag !== 'Failure') return;
    const error = Cause.squash(exit.cause);
    assert.ok(Cause.isUnknownError(error));
    assert.ok(error.cause instanceof ViewServerStartupFailed);
    assert.equal(error.cause.cleanupComplete, true);
    assert.equal(existsSync(error.cause.root), false, 'partial acquisition must not leave a consumer behind');
    assert.ok(startupPid, 'startup reached a real OS child before failing or being cancelled');
    assertExited(startupPid);
  })));
}

// @feature docs/engineering/testing/architecture.md#共享服务
test('unconfirmed real service cleanup preserves the consumer and its diagnostic bytes', () => Effect.runPromise(Effect.scoped(Effect.gen(function*() {
  const workspace = yield* acquireSharedWorkspace();
  const instance = workspace.instance;
  const path = join(workspace.root, '.git/concord/cleanup-diagnostic.txt');
  const diagnostic = Buffer.from('unconfirmed service cleanup retained for diagnosis\n');
  yield* Effect.tryPromise(async () => {
    const intended = new Error('intentional failure with stop subprocess unavailable');
    const original = childProcess.spawn;
    let blockedStops = 0;
    const probe = mock.method(childProcess, 'spawn', function(...args: unknown[]) {
      const argv = args[1];
      if (Array.isArray(argv) && argv[argv.indexOf('--root') + 1] === workspace.root && argv.at(-2) === 'server' && argv.at(-1) === 'stop') {
        blockedStops++;
        throw new Error('intentional server stop subprocess failure');
      }
      return Reflect.apply(original, childProcess, args);
    });
    try {
      syncBuiltinMocks();
      await assert.rejects(workspace.run(async () => {
        writeFileSync(path, diagnostic);
        throw intended;
      }), cause => cause instanceof AggregateError && cause.errors.includes(intended));
      assert.equal(blockedStops, 1, 'cleanup reaches the real stop subprocess boundary');
      assert.equal(existsSync(workspace.root), true, 'unconfirmed service cleanup must retain the root');
      assert.deepEqual(readFileSync(path), diagnostic);
      assert.doesNotThrow(() => process.kill(instance.pid, 0), 'the actual service remains alive until explicit recovery');
    } finally {
      probe.mock.restore();
      syncBuiltinMocks();
      if (existsSync(workspace.root)) {
        const stopped = await command(workspace.root, ['server', 'stop']);
        assert.equal(stopped.status, 0, stopped.stdout + stopped.stderr);
        assertExited(instance.pid);
        rmSync(workspace.root, { recursive: true, force: true });
      }
    }
    assertRemoved(workspace, instance);
  });
}))));
