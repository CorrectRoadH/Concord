import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { Schema } from 'effect';
import { machineSchema } from '../../src/model/index.ts';
import { runCli } from '../support/cli.ts';
import { tmpdir } from '../support/temporary.ts';

// @feature docs/feature/local-sdlc/cli.md#机器可读-schema
test('schema is available without a repository and rejects unknown configuration fields', async () => {
  const root = mkdtempSync(join(tmpdir(), 'concord-schema-'));
  try {
    for (const name of ['config', 'test-adapter', 'change-preview', 'model', 'workspace-wait']) {
      const result = await runCli({ argv: ['schema', name], cwd: root, env: process.env });
      assert.equal(result.exitCode, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), machineSchema(name));
      assert.equal(JSON.parse(result.stdout).$schema, 'https://json-schema.org/draft/2020-12/schema');
    }
    const document = machineSchema('config');
    assert.equal(Schema.decodeUnknownSync(Schema.Struct({ additionalProperties: Schema.Boolean }))(document).additionalProperties, false);
    const missing = await runCli({ argv: ['schema', 'missing', '--json'], cwd: root, env: process.env });
    assert.equal(missing.exitCode, 1);
    assert.deepEqual(JSON.parse(missing.stderr).details.available, ['config', 'test-adapter', 'change-preview', 'model', 'workspace-wait']);
    assert.equal(JSON.parse(missing.stderr).error, 'SchemaNotFound');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// @use-case docs/feature/web-workbench/use-case/review-pull-request.md
test('view verify checks strict preview data without a project', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'concord-preview-verify-'));
  const oid = 'a'.repeat(40);
  const value = { format: 'concord.change-preview/v1', comparison: { base: oid, head: oid, mergeBase: oid, baseLabel: 'master' }, entries: [] };
  const call = async () => runCli({ argv: ['view', 'verify', directory, '--json'], cwd: directory, env: process.env });
  try {
    mkdirSync(join(directory, 'assets'));
    for (const file of ['index.html', 'FONT-LICENSE.html']) writeFileSync(join(directory, file), 'fixture');
    writeFileSync(join(directory, 'changes.json'), JSON.stringify(value));
    const valid = await call();
    assert.equal(valid.exitCode, 0, valid.stderr);
    assert.deepEqual(JSON.parse(valid.stdout), { operation: 'view-verify', directory, comparison: value.comparison, files: 0 });
    writeFileSync(join(directory, 'changes.json'), JSON.stringify({ ...value, comparison: { ...value.comparison, extra: true } }));
    const invalid = await call();
    assert.equal(invalid.exitCode, 1);
    assert.equal(JSON.parse(invalid.stderr).error, 'PreviewDataInvalid');
    assert.equal(JSON.parse(invalid.stderr).details.path, 'comparison.extra');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
