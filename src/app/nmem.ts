// @concord-file
// @concord-implements docs/feature/local-sdlc/use-case/recall-and-maintain-memory.md#nmem
import { isAbsolute } from 'node:path';
import { Effect, Schema } from 'effect';
import { OwnedProcess, hasConfirmedOwnedGroupCleanup } from '../base/process/index.ts';
import { Sources } from '../base/sources/index.ts';
import { ConcordError, MemoryKey, type NmemConfig, NmemTarget, Text, type Repository } from '../model/index.ts';

const RecordSchema = Schema.Struct({
  id: MemoryKey, title: Schema.NullOr(Schema.String), content: Text, labels: Schema.Array(Text), space_id: MemoryKey,
});
const Matches = Schema.Struct({ memories: Schema.Array(RecordSchema).check(Schema.isMaxLength(10)) });
type Scope = typeof NmemConfig.Type;
type Request = { readonly query: string } | { readonly id: string };

function memoryId(config: Scope, value: string) {
  if (!value.startsWith('nmem:')) return Schema.decodeUnknownSync(MemoryKey)(value);
  const prefix = `nmem:${config.spaceId}:`;
  if (!Schema.is(NmemTarget)(value) || !value.startsWith(prefix)) throw new Error();
  return Schema.decodeUnknownSync(MemoryKey)(value.slice(prefix.length));
}

function decodeRecords(stdout: string, config: Scope, id: string | undefined) {
  const value: unknown = JSON.parse(stdout);
  const records = id === undefined ? Schema.decodeUnknownSync(Matches)(value).memories : [Schema.decodeUnknownSync(RecordSchema)(value)];
  const label = config.projectLabel.toLowerCase();
  return records.filter(record => {
    if (record.space_id !== config.spaceId || !record.labels.length) throw new Error();
    // nmem label search can include related labels such as app-install.
    const matches = record.labels.some(candidate => candidate.toLowerCase() === label);
    if (id !== undefined && (record.id !== id || !matches)) throw new Error();
    return matches;
  }).map(record => {
    return {
      provider: 'nmem' as const, spaceId: config.spaceId, id: record.id,
      reference: `nmem:${config.spaceId}:${record.id}`, title: record.title || record.id, body: record.content,
    };
  });
}

export const readNmem = Effect.fn('memory.nmem')(function*(repo: Repository, request: Request) {
  const config = repo.config.memory;
  if (config?.provider !== 'nmem') return yield* Effect.fail(new ConcordError('MemoryUnsupported', 'This project uses local Memory. Use concord show <path>.'));
  if ('query' in request && !request.query.trim()) return yield* Effect.fail(new ConcordError('InvalidInput', 'recall/search query must be non-empty'));
  const processService = yield* OwnedProcess;
  const startup = processService.environment.env;
  const id = yield* Effect.try({
    try: () => 'id' in request ? memoryId(config, request.id) : undefined,
    catch: () => new ConcordError('MemoryScopeMismatch', 'Expected an ID or reference in the configured Space. Look up legacy references again with memory search.'),
  });
  const args = 'query' in request
    ? ['search', '--space-id', config.spaceId, '--label=' + config.projectLabel, '-n', '10', '--', request.query]
    : ['show', '--space-id', config.spaceId, '--', id!];
  const unavailable = () => new ConcordError('MemoryUnavailable', 'Cannot run a trusted nmem CLI. Check the installation and local login.');
  const trusted = yield* processService.resolveExecutable(repo.root, 'nmem', startup.PATH ?? '').pipe(Effect.mapError(unavailable));
  if (!trusted) return yield* Effect.fail(unavailable());
  const env: NodeJS.ProcessEnv = { PATH: trusted.path };
  for (const name of ['HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'NMEM_CLI_CONFIG_DIR', 'NMEM_APP_CONFIG_DIR', 'SSL_CERT_FILE', 'SSL_CERT_DIR']) {
    const value = startup[name];
    if (value && isAbsolute(value)) env[name] = value;
  }
  for (const name of ['NMEM_API_URL', 'NMEM_API_KEY', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy']) {
    if (startup[name]) env[name] = startup[name];
  }
  const sources = yield* Sources;
  const result = yield* Effect.scoped(Effect.gen(function*() {
    const cwd = yield* sources.temporaryDirectory('concord-nmem-');
    return yield* processService.run([trusted.executable, '--json', 'm', ...args], {
      cwd, env, timeoutMs: 30_000, outputLimitBytes: 2 * 1024 * 1024,
    });
  })).pipe(Effect.mapError(unavailable));
  if (!hasConfirmedOwnedGroupCleanup(result)) return yield* Effect.fail(new ConcordError('MemoryCleanupUnconfirmed', 'Could not confirm nmem process cleanup.'));
  if (result.timedOut) return yield* Effect.fail(new ConcordError('MemoryTimeout', 'nmem exceeded its 30 second deadline.'));
  if (result.outputLimitExceeded || result.error || result.exitCode !== 0) return yield* Effect.fail(unavailable());
  const documents = yield* Effect.try({
    try: () => decodeRecords(result.stdout, config, id),
    catch: () => new ConcordError('MemoryInvalidResponse', 'nmem returned invalid or out-of-scope records.'),
  });
  return 'query' in request
    ? { operation: 'memory-search', provider: 'nmem', query: request.query, limit: 10, documents }
    : { operation: 'memory-show', provider: 'nmem', document: documents[0]! };
});
