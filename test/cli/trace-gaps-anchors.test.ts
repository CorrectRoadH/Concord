import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { Schema } from 'effect';
import { runCli } from '../support/cli.ts';
import { createConsumer } from '../support/consumer.ts';

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({
  operation: Schema.Literal('trace-gaps'),
  featureAnchors: Schema.Array(Schema.Struct({ ref: Schema.String })),
})));

// @use-case docs/feature/local-sdlc/use-case/inspect-relationship-gaps.md#list-gaps
test('trace gaps JSON reports canonical property refs and check rejects duplicate IDs', async () => {
  const root = await createConsumer();
  const path = 'docs/feature/run/README.md';
  mkdirSync(join(root, 'docs/feature/run'), { recursive: true });
  mkdirSync(join(root, 'test'), { recursive: true });
  writeFileSync(join(root, path), '# Run\n## Properties\n### Reference deletion {#delete}\n');
  const gaps = async (flags: readonly string[]) => {
    const result = await runCli({ argv: ['--root', root, '--json', ...flags, 'trace', 'gaps'], cwd: process.cwd(), env: process.env });
    assert.equal(result.exitCode, 0, JSON.stringify(result));
    return decode(result.stdout).featureAnchors;
  };
  assert.deepEqual(await gaps([]), [{ ref: `${path}#delete` }]);
  writeFileSync(join(root, 'test/run.test.ts'), `// @feature ${path}#reference-deletion\n`);
  assert.deepEqual(await gaps(['--fresh']), []);

  writeFileSync(join(root, path), '# Run\n## Properties\n### Reference deletion {#delete}\n### Another {#delete}\n');
  const check = await runCli({ argv: ['--root', root, '--json', '--dry-run', 'check'], cwd: process.cwd(), env: process.env });
  assert.equal(check.exitCode, 1, JSON.stringify(check));
  const report = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({
    findings: Schema.Array(Schema.Struct({ code: Schema.String, path: Schema.String })),
  })))(check.stdout);
  assert.ok(report.findings.some(item => item.code === 'DuplicateAnchor' && item.path === path));
});
