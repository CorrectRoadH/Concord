// 跨进程保证：进程终止与信号——Scope 成功、失败或超时后都等待共享视图服务退出并删除 socket。
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { test } from 'node:test';
import { Effect } from 'effect';
import { createConsumer } from '../support/consumer.ts';
import { acquireSharedViewFixture, FrozenViewRepository } from '../support/shared-view-fixture.ts';
import { fetchFresh, parseWorkspaceProjection, writeProjectConfig } from '../support/support.ts';
import { record } from '../support/workspace-server-fixture.ts';

// Each outcome closes its own service, but all start from the same initialized template.
async function createViewRepository() {
  const root = await createConsumer();
  writeProjectConfig(root, { testRoots: [] });
  return FrozenViewRepository.open(root);
}

for (const mode of ['success', 'assertion-failure', 'timeout'] as const) {
  // @feature docs/engineering/testing/architecture.md#共享服务
  test(`shared view service restores its frozen fixture and releases process and worktree after ${mode}`, () => Effect.runPromise(Effect.gen(function*() {
    let root: string | undefined;
    let pid: number | undefined;
    let service: Awaited<ReturnType<typeof record>> | undefined;
    let reachedOutcome = false;
    const exit = yield* Effect.exit(Effect.scoped(Effect.gen(function*() {
      const fixture = yield* acquireSharedViewFixture(undefined, createViewRepository);
      root = fixture.root;
      pid = fixture.server.process.pid;
      service = record(fixture.root);
      yield* Effect.tryPromise(async () => {
        assert.equal(pid, service?.pid, 'the fixture directly owns server run without a View host');
        const url = new URL('/api/workspace', fixture.server.address);
        const before = parseWorkspaceProjection(await (await fetchFresh(url)).text())!;
        const server = fixture.server;
        writeFileSync(join(fixture.root, 'docs/extra.md'), '# Added between cases\n');
        await fixture.ready();
        await fixture.restore();
        assert.equal(fixture.server, server);
        assert.equal(fixture.server.process.pid, pid);
        assert.equal(record(fixture.root).pid, service?.pid, 'restoring a case keeps the worker service process');
        assert.equal(record(fixture.root).token, service?.token, 'restoring a case keeps the service instance');
        assert.equal(existsSync(join(fixture.root, 'docs/extra.md')), false);
        const after = parseWorkspaceProjection(await (await fetchFresh(url)).text())!;
        assert.equal(after.projection.sourceDigest, before.projection.sourceDigest);
      });
      reachedOutcome = true;
      if (mode === 'assertion-failure') yield* Effect.sync(() => assert.fail('Intentional lifecycle failure'));
      if (mode === 'timeout') yield* Effect.never.pipe(Effect.timeout(1));
    })));
    assert.equal(reachedOutcome, true, 'fixture body reached its intended outcome');
    assert.equal(exit._tag, mode === 'success' ? 'Success' : 'Failure', inspect(exit, { depth: 8 }));
    assert.ok(root && pid);
    assert.equal(existsSync(root), false, 'scope deletes the stopped service worktree');
    const stoppedPid = pid;
    assert.throws(() => process.kill(stoppedPid, 0), { code: 'ESRCH' }, 'scope waits for service exit');
    assert.ok(service);
    assert.equal(existsSync(service.socket.path), false, 'scope removes the service socket outside the worktree');
    const stoppedServicePid = service.pid;
    let processState = 'gone', exited = false;
    try {
      process.kill(stoppedServicePid, 0);
      if (process.platform === 'linux') {
        processState = readFileSync(`/proc/${stoppedServicePid}/stat`, 'utf8');
        exited = /^[ZX] /u.test(processState.slice(processState.lastIndexOf(')') + 2));
      }
    } catch (cause) {
      if (!['ESRCH', 'ENOENT'].includes((cause as NodeJS.ErrnoException).code ?? '')) throw cause;
      exited = true;
    }
    assert.equal(exited, true, `scope waits for the workspace service process: ${processState}`);
  })));
}
