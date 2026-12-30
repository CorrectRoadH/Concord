import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { verifyChangePreview } from '../../src/app/index.ts';
import { runApplication } from '../support/repository.ts';
import { tmpdir } from '../support/temporary.ts';

// @use-case docs/feature/web-workbench/use-case/review-pull-request.md
test('preview verification rejects symbolic links and unexpected directory entries', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'concord-preview-directory-'));
  const oid = 'a'.repeat(40);
  const value = { format: 'concord.change-preview/v1', comparison: { base: oid, head: oid, mergeBase: oid, baseLabel: 'master' }, entries: [] };
  const verify = () => runApplication(verifyChangePreview(directory));
  try {
    mkdirSync(join(directory, 'assets'));
    for (const file of ['index.html', 'FONT-LICENSE.html']) writeFileSync(join(directory, file), 'fixture');
    writeFileSync(join(directory, 'changes.json'), JSON.stringify(value));
    const link = join(directory, 'assets/link');
    symlinkSync('../changes.json', link);
    await assert.rejects(verify(), { code: 'PreviewDirectoryInvalid', details: { path: link } });
    rmSync(link);
    const extra = join(directory, 'extra');
    writeFileSync(extra, 'extra');
    await assert.rejects(verify(), { code: 'PreviewDirectoryInvalid', details: { path: extra } });
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
