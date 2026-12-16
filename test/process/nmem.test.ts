// 跨进程保证：外部程序——nmem 子进程在隔离目录中接收系统连接配置与查询参数，Concord 拒绝越界响应。
import assert from 'node:assert/strict';
import { join, delimiter } from 'node:path';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { tmpdir } from '../support/temporary.ts';
import { createConsumer } from '../support/consumer.ts';
import { runCli } from '../support/cli.ts';
import { decode, ProjectSchema } from '../../src/model/index.ts';

const memory = { provider: 'nmem', spaceId: 'engineering', projectLabel: 'App' };

// @use-case docs/feature/local-sdlc/use-case/recall-and-maintain-memory.md#nmem
test('nmem is an exclusive memory provider with a closed configuration', () => {
  for (const invalid of [[memory], { ...memory, service: 'team' }, { ...memory, provider: 'local' }, { ...memory, apiUrl: 'https://example.org' }, { ...memory, spaceId: 'x:y' }]) {
    assert.throws(() => decode(ProjectSchema, { memory: invalid }, 'project'));
  }
});

// @use-case docs/feature/local-sdlc/use-case/recall-and-maintain-memory.md#nmem
test('CLI scopes nmem reads and keeps qualified references usable offline', { skip: process.platform === 'win32' }, async () => {
  const root = await createConsumer();
  const bin = mkdtempSync(join(tmpdir(), 'concord-memory-cli-'));
  const calls = join(bin, 'calls');
  const config = join(root, 'concord.config.ts');
  const local = 'export default {} as const;';
  const record = { id: 'record', title: 'Incident', content: 'remote body', space_id: memory.spaceId, labels: ['app'] };
  const payload = join(bin, 'payload');
  const target = 'nmem:engineering:record';
  const env = { ...process.env, PATH: bin + delimiter + process.env.PATH, NMEM_API_URL: 'https://example.org', NMEM_API_KEY: 'fixture' };
  async function call(args: string[], expected = 0) {
    const result = await runCli({ argv: ['--root', root, '--server', 'command', '--json', ...args], cwd: root, env });
    assert.equal(result.exitCode, expected, JSON.stringify({ args, result }));
    return result.stdout + result.stderr;
  }
  try {
    writeFileSync(join(bin, 'nmem'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (process.env.NMEM_API_URL !== 'https://example.org' || process.env.NMEM_API_KEY !== 'fixture' || process.cwd() === ${JSON.stringify(root)}) process.exit(1);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args)+'\\n');
const record = JSON.parse(fs.readFileSync(${JSON.stringify(payload)}, 'utf8'));
console.log(JSON.stringify(args.includes('search') ? { memories: [record, { ...record, id: 'unrelated', labels: ['app-install'], content: 'unrelated body' }] } : record));
`, { mode: 0o755 });
    writeFileSync(payload, JSON.stringify(record));
    await call(['new', 'issue', 'example']);
    await call(['new', 'memory', 'legacy']);
    await call(['issue', 'link', 'example', 'memory/legacy.md']);
    writeFileSync(config, 'export default ' + JSON.stringify({ memory }) + ' as const;\n');
    for (const args of [['list', 'memory'], ['new', 'memory', 'blocked'], ['memory', 'link', 'legacy', 'docs/feature/foo/README.md']]) {
      assert.match(await call(args, 1), /MemoryUnsupported/u);
    }
    assert.match(await call(['memory', 'show', 'nmem:other:record'], 1), /MemoryScopeMismatch/u);
    assert.match(await call(['memory', 'search', '  '], 1), /InvalidInput/u);
    assert.match(await call(['memory', 'show', 'nmem:engineering:engineering:record'], 1), /MemoryScopeMismatch/u);
    assert.equal(existsSync(calls), false);
    const query = 'legacy --api-url bad';
    const found = await call(['memory', 'search', query]);
    assert.match(found, /nmem:engineering:record/u);
    assert.doesNotMatch(found, /legacy.md|unrelated/u);
    assert.equal(readFileSync(calls, 'utf8').trim(), JSON.stringify(['--json', 'm', 'search', '--space-id', memory.spaceId, '--label=App', '-n', '10', '--', query]));
    assert.match(await call(['memory', 'show', 'record']), /remote body/u);
    await call(['issue', 'link', 'example', '--role', 'root-cause', target]);
    assert.doesNotMatch(readFileSync(join(root, 'docs/issues/example.md'), 'utf8'), /remote body/u);
    for (const invalid of [{ space_id: 'elsewhere' }, { labels: [] }, { labels: ['app-install'] }, { id: 'different' }]) {
      writeFileSync(payload, JSON.stringify({ ...record, ...invalid }));
      const response = await call(['memory', 'show', 'record'], 1);
      assert.match(response, /MemoryInvalidResponse/u);
      assert.doesNotMatch(response, /remote body/u);
    }
    writeFileSync(payload, JSON.stringify({ ...record, labels: [] }));
    assert.match(await call(['memory', 'search', 'bad-label'], 1), /MemoryInvalidResponse/u);
    await call(['check']);
    const workspace = await call(['workspace', 'show']);
    assert.match(workspace, /unverified/u);
    assert.doesNotMatch(workspace, /remote body/u);
    writeFileSync(config, local);
    await call(['check']);
    assert.match(await call(['show', 'docs/issues/example.md']), /unverified/u);
    await call(['issue', 'unlink', 'example', '--role', 'root-cause', target]);
    const path = join(root, 'docs/issues/example.md');
    const legacy = 'nmem:team:engineering:record';
    writeFileSync(path, readFileSync(path, 'utf8').replace('memory/legacy.md', legacy));
    await call(['check']);
    await call(['issue', 'unlink', 'example', legacy]);
    await call(['issue', 'close', 'example', '--reason', 'resolved']);
  } finally { rmSync(bin, { recursive: true, force: true }); }
});
