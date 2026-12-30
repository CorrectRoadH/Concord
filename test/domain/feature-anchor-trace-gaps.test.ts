import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { traceGaps } from '../../src/app/index.ts';
import { buildTrace } from '../../src/domain/trace/index.ts';
import { createConsumer } from '../support/consumer.ts';
import { LocalRepository } from '../support/repository.ts';
import { writeProjectConfig } from '../support/support.ts';

const path = 'docs/feature/run/README.md';

// @use-case docs/feature/local-sdlc/use-case/inspect-relationship-gaps.md#fill-feature-anchors
test('Feature properties require direct active tests with unambiguous page-local anchors', async () => {
  const root = await createConsumer();
  writeProjectConfig(root, { sourceRoots: ['src'], testRoots: ['test'] });
  for (const dir of ['docs/feature/run', 'docs/feature/abc', 'docs/engineering/tools', 'src', 'test']) mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, path), [
    '# Run', '## 性质', '### Recovery {#recover}', '### Exact Slug {#slug}', '### A  B {#folded}',
    '### 无标识', '#### Nested {#nested}', '> ### Quote {#quote}', '```md', '### Example {#example}', '```',
    '### Code only {#z}', '### Retired {#a}', '### Same {#first}', '### Same {#second}',
    '### Conflict {#third}', '### Explicit wins {#conflict}', '### Shared {#fourth}',
    '## Other', '### Shared', '### Navigation {#nav}', '## Properties {#section}', '### 中文 {#末尾}',
  ].join('\n'));
  for (const other of ['docs/feature/abc/README.md', 'docs/feature/run/cli.md', 'docs/engineering/tools/README.md']) {
    writeFileSync(join(root, other), '# Other\n## Properties\n### Recovery {#recover}\n');
  }
  for (const ref of ['', '#recover', '#exact-slug', '#a-b', '#same', '#conflict', '#shared', '#nav', '#a']) {
    writeFileSync(join(root, 'test', `case${ref.slice(1)}.ts`), `// @feature ${path}${ref}\n${ref === '#a' ? '// @status retired\n' : ''}`);
  }
  writeFileSync(join(root, 'src/run.ts'), `// @concord-file\n// @concord-implements ${path}#z\nexport const run = true;\n`);
  const repo = await LocalRepository.open(root);
  try {
    const result = await traceGaps(repo, 'off');
    assert.deepEqual(result.featureAnchors, [
      { ref: 'docs/feature/abc/README.md#recover' },
      ...['z', 'a', 'first', 'second', 'third', 'fourth', '末尾'].map(id => ({ ref: `${path}#${id}` })),
    ]);
    assert.equal(result.contracts.some(item => item.path === path), false);
    assert.equal(result.cliPages.length, 1);
  } finally { repo.close(); }
});

// @use-case docs/feature/local-sdlc/use-case/inspect-relationship-gaps.md#fill-feature-anchors
test('a property ID repeated by another explicit heading invalidates trace', async () => {
  const root = await createConsumer();
  mkdirSync(join(root, 'docs/feature/run'), { recursive: true });
  writeFileSync(join(root, path), '# Run\n## Properties\n### One {#id}\n## Other {#id}\n');
  const repo = await LocalRepository.open(root);
  try {
    const trace = await buildTrace(repo, 'off');
    assert.ok(trace.findings.some(item => item.path === path && item.code === 'DuplicateAnchor' && item.line === 3));
    await assert.rejects(traceGaps(repo, 'off'), { code: 'TraceInvalid' });
  } finally { repo.close(); }
});
