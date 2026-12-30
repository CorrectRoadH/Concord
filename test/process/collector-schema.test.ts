// 跨进程保证：外部程序——独立 JavaScript 采集器通过标准流交换协议消息，命令退出后观察库可重新打开。
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { Schema, SchemaRepresentation } from 'effect';
import { createConsumer, retainConsumer } from '../support/consumer.ts';
import { createDocument } from '../support/operations.ts';
import { LocalRepository, runApplication } from '../support/repository.ts';
import { getWorkspaceSnapshot } from '../../src/app/index.ts';
import { runCli } from '../support/cli.ts';
import { tmpdir } from '../support/temporary.ts';

// @feature docs/feature/local-sdlc/cli.md#adapter-协议
test('dependency-free JavaScript collector exchanges conform to the advertised protocol schema', async () => {
  const root = await createConsumer();
  const scratch = mkdtempSync(join(tmpdir(), 'concord-collector-schema-'));
  const transcript = join(scratch, 'transcript.jsonl');
  const call = async (args: string[], server: 'command' | 'shared' = 'shared') => {
    const result = await runCli({ argv: ['--root', root, `--server=${server}`, '--json', ...args], cwd: root, env: process.env });
    assert.equal(result.exitCode, 0, result.stdout + result.stderr);
    return JSON.parse(result.stdout);
  };
  try {
    const repo = await LocalRepository.open(root);
    try { await createDocument(repo, 'feature', { id: 'cart', title: 'Cart' }); }
    finally { repo.close(); }
    mkdirSync(join(root, 'test'), { recursive: true });
    writeFileSync(join(root, 'test/cart.ts'), '// @feature docs/feature/cart/README.md\n// @name cart\nexport const testBody = () => { throw new Error("must not execute"); };\n');
    // Explicit JavaScript consumer fixture: it imports no Concord implementation.
    writeFileSync(join(root, 'adapter.mjs'), `import { readFileSync, appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
if (process.argv[2] === 'collect') process.exit(0);
const request = JSON.parse(readFileSync(0, 'utf8'));
const payload = request.op === 'collect-plan'
  ? { invocations: [{ invocationId: 'collect', argv: [process.execPath, 'adapter.mjs', 'collect'], cwd: '.', envNames: [], reports: [] }], planContext: {} }
  : { cases: [{ nativeId: 'cart:add', project: 'cart', file: 'test/cart.ts', kind: 'leaf', range: { startLine: 3, endLine: 3, sourceDigest: 'sha256:' + createHash('sha256').update(readFileSync('test/cart.ts')).digest('hex') }, tags: { layer: 'unit' }, provenance: 'cart/1' }], capabilities: { realCollection: true, leaf: true, parameterGroups: false, range: true, rangeTrivia: true, tags: true }, completeness: { complete: true, gaps: [] } };
const response = { format: request.format, op: request.op, requestId: request.requestId, planId: request.context.planId, inputs: request.context.inputs, payload };
appendFileSync(${JSON.stringify(transcript)}, JSON.stringify(request) + '\\n' + JSON.stringify(response) + '\\n');
process.stdout.write(JSON.stringify(response));
`);
    writeFileSync(join(root, 'concord.config.ts'), `export default ${JSON.stringify({ testRoots: ['test'], sourceRoots: [], testAdapters: [{ id: 'cart', include: ['test'], argv: [process.execPath, 'adapter.mjs'], implementationFiles: ['adapter.mjs'], inputRoots: [], frameworkVersion: 'cart/1', lockFiles: [], envNames: [] }] })};\n`);
    await call(['test', 'discover'], 'command');
    // The discovery command must release the observation store before a direct reader opens it.
    const workspace = await runApplication(getWorkspaceSnapshot(root, 'use'));
    // The two show calls and list share a single service for this adapter configuration.
    try {
      const listed = await call(['test', 'list']);
      const shown = await call(['test', 'show', listed.cases[0].id]);
      assert.deepEqual(shown.bindings, listed.bindings);
      assert.equal(shown.bindings[0].current, true);
      assert.equal(shown.bindings[0].nativeCases[0].nativeId, 'cart:add');
      assert.deepEqual(shown.bindings[0].nativeCases[0].tags, { layer: 'unit' });
      assert.deepEqual(workspace.bindings, listed.bindings);
      writeFileSync(join(root, 'test/cart.ts'), readFileSync(join(root, 'test/cart.ts'), 'utf8') + '// changed after collection\n');
      const stale = await call(['test', 'show', listed.cases[0].id]);
      assert.equal(stale.bindings[0].current, false);
      assert.equal(stale.bindings[0].complete, false);
      assert.deepEqual(stale.bindings[0].nativeCases, []);
      assert.ok(stale.bindings[0].gaps.includes('NativeObservationStale'));
      assert.ok(stale.observations.length > 0);
    } finally {
      try { await call(['server', 'stop']); }
      catch (cause) { retainConsumer(root); throw cause; }
    }
    const protocol = await call(['schema', 'test-adapter']);
    const decoder = SchemaRepresentation.fromJsonSchemaDocument({ dialect: 'draft-2020-12', schema: protocol, definitions: {} }, { patterns: 'apply' });
    const validate = Schema.toStandardSchemaV1(Schema.toType(decoder), { parseOptions: { onExcessProperty: 'error' } })['~standard'].validate;
    const messages = readFileSync(transcript, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.equal(messages.length, 4, 'Each collection operation exchanges one request and response');
    assert.deepEqual([...new Set(messages.map(message => message.op))].sort(), ['collect-parse', 'collect-plan']);
    for (const message of messages) {
      assert.equal((await validate(message)).issues, undefined, JSON.stringify(message));
      assert.ok((await validate({ ...message, extra: true })).issues);
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});
