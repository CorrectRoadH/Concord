import { openWriteRepository, openReadRepository } from "../../base/workspace/index.ts";
import type { Workspace } from '../../base/workspace/index.ts';
import type { Sources } from '../../base/sources/index.ts';
import type { OwnedProcess } from '../../base/process/index.ts';
import type { Publication } from "../../base/publication/index.ts";
import { Effect, Semaphore } from "effect";
import { FeedbackCacheWriter, readFeedbackCache, mergeFeedbackCache } from "../../base/cache/index.ts";
import { FeedbackConnectionSchema, FeedbackSourceSchema, RemoteFeedbackSchema, feedbackIdentity, feedbackTimestampKey, type feedback_schema_FeedbackConnection as FeedbackConnection, type FeedbackItem, type FeedbackSource, type RemoteFeedback } from "../../model/index.ts";
import { loadDocuments } from "../documents/index.ts";
import { renderDocument } from "../../model/index.ts";
import { fetchFeedback, type FeedbackTransport } from "./feedback-providers.ts";
import { checkGhConnection, fetchGhFeedback } from "./feedback-gh.ts";
import { ConcordError, ProjectSchema, canonical, decode, digest, failure, type DocumentMeta, type DocumentRecord, type MutationReceipt } from "../../model/index.ts";
import type { LocalRepository } from "../../base/workspace/index.ts";
import { renderTypeScriptConfig } from "../../base/workspace/index.ts";
import { FeedbackFilterSchema, matchesFeedback, type FeedbackFilter } from "../../model/index.ts";

export interface FeedbackSyncOptions {
  readonly url?: string;
  readonly dryRun?: boolean;
  readonly transport?: FeedbackTransport;
  /** Test-only credential injection; production callers leave this unset. */
  readonly credential?: string;
  readonly signal?: AbortSignal;
}

export interface FeedbackSyncReceipt extends MutationReceipt {
  readonly connection: FeedbackConnection;
  readonly fetched: number;
  readonly imported: number;
  readonly warnings: readonly string[];
}

const attempt = <A>(name: string, evaluate: () => A | Promise<A>): Effect.Effect<A, ConcordError> => Effect.tryPromise({
  try: async () => await evaluate(),
  catch: failure,
}).pipe(Effect.uninterruptible, Effect.withSpan(name));

// @concord-begin
// @concord-implements docs/feature/feedback/architecture.md
function withRepository<A>(
  root: string,
  use: (repo: LocalRepository) => Effect.Effect<A, ConcordError>,
  dryRun: boolean,
): Effect.Effect<A, ConcordError, Publication | Workspace> {
  return Effect.acquireRelease(
    openWriteRepository(root, { dryRun }),
    (repo) => Effect.sync(() => repo.close()),
  ).pipe(Effect.flatMap(repo => Effect.acquireRelease(
    attempt('feedback.snapshot', () => repo.beginSnapshot()),
    () => Effect.sync(() => repo.endSnapshot()),
  ).pipe(Effect.flatMap(() => use(repo)))), Effect.scoped);
}

function configSnapshot(repo: LocalRepository, connectionId: string): { readonly source: string; readonly digest: string; readonly connection: FeedbackConnection } {
  const source = repo.read(repo.configSnapshot.path);
  if (source === undefined) throw new ConcordError('ProjectNotFound', `${repo.configSnapshot.path} disappeared before feedback synchronization`);
  const matches = (repo.config.feedbackConnections ?? []).filter((connection) => connection.id === connectionId);
  if (matches.length !== 1) throw new ConcordError(matches.length === 0 ? 'FeedbackConnectionNotFound' : 'InvalidData', `Expected one feedback connection with ID ${connectionId}, found ${matches.length}`);
  return { source, digest: repo.configSnapshot.digest, connection: matches[0]! };
}

function assertReturnedConnection(expected: FeedbackConnection, input: unknown): FeedbackConnection {
  const actual = decode(FeedbackConnectionSchema, input, 'fetched feedback connection');
  const fixed = expected.provider === 'github'
    ? actual.provider === 'github' && actual.id === expected.id && actual.transport === expected.transport && actual.credentialEnv === expected.credentialEnv && actual.owner === expected.owner && actual.repo === expected.repo
    : actual.provider === 'linear' && actual.id === expected.id && actual.credentialEnv === expected.credentialEnv && actual.team === expected.team;
  if (!fixed) throw new ConcordError('FeedbackConnectionMismatch', 'Provider changed immutable connection fields');
  if (expected.provider === 'github' && actual.provider === 'github') {
    if (actual.repositoryId === undefined) throw new ConcordError('FeedbackConnectionUnbound', 'GitHub fetch did not resolve a repository ID');
    if (expected.repositoryId !== undefined && actual.repositoryId !== expected.repositoryId) throw new ConcordError('FeedbackConnectionMismatch', 'GitHub repository identity differs from the bound connection');
  }
  if (expected.provider === 'linear' && actual.provider === 'linear') {
    if (actual.organizationId === undefined || actual.teamId === undefined) throw new ConcordError('FeedbackConnectionUnbound', 'Linear fetch did not resolve organization and team IDs');
    if (expected.organizationId !== undefined && actual.organizationId !== expected.organizationId) throw new ConcordError('FeedbackConnectionMismatch', 'Linear organization identity differs from the bound connection');
    if (expected.teamId !== undefined && actual.teamId !== expected.teamId) throw new ConcordError('FeedbackConnectionMismatch', 'Linear team identity differs from the bound connection');
  }
  return actual;
}

function distinctRemote(input: readonly RemoteFeedback[]): { readonly items: readonly RemoteFeedback[]; readonly warnings: readonly string[] } {
  const items = new Map<string, RemoteFeedback>();
  const warnings: string[] = [];
  for (const candidate of input) {
    const remote = decode(RemoteFeedbackSchema, candidate, 'fetched feedback item');
    const identity = feedbackIdentity(remote);
    const prior = items.get(identity);
    if (prior === undefined) {
      items.set(identity, remote);
      continue;
    }
    const version = feedbackTimestampKey(remote.updatedAt);
    const priorVersion = feedbackTimestampKey(prior.updatedAt);
    if (version > priorVersion) items.set(identity, remote);
    else if (version === priorVersion && comparableRemote(remote) !== comparableRemote(prior)) {
      warnings.push(`Remote identity ${identity} had conflicting payloads at ${remote.updatedAt}; preserved the first payload.`);
    }
  }
  return { items: [...items.values()].sort((left, right) => feedbackIdentity(left).localeCompare(feedbackIdentity(right))), warnings };
}

function comparableRemote(remote: RemoteFeedback): string {
  return canonical({ ...remote, updatedAt: feedbackTimestampKey(remote.updatedAt) });
}

function importedId(remote: RemoteFeedback): string {
  return `feedback-${remote.provider}-${remote.id}`;
}
// @concord-end

// @concord-begin
// @concord-implements docs/feature/feedback/use-case/manage-local-observations.md#link
// @concord-implements docs/feature/feedback/use-case/triage-feedback.md#验收
function issueRecord(record: DocumentRecord): FeedbackItem['document'] {
  if (record.metadata.kind !== 'issue') throw new ConcordError('InvalidDocumentKind', `${record.path} is not feedback`);
  return record as FeedbackItem['document'];
}

export function listFeedback(repo: LocalRepository, inspectedDocuments?: readonly DocumentRecord[], filter: FeedbackFilter = {}): readonly FeedbackItem[] {
  const selected = decode(FeedbackFilterSchema, filter, 'feedback filters');
  const documents = (inspectedDocuments ?? loadDocuments(repo, ['issue'])).filter((document): document is DocumentRecord & { readonly metadata: Extract<DocumentMeta, { kind: 'issue' }> } => document.metadata.kind === 'issue');
  let cached: ReturnType<typeof readFeedbackCache> = { items: new Map(), warnings: [] };
  let cacheWarning: string | undefined;
  try { cached = readFeedbackCache(repo); }
  catch (cause) { cacheWarning = `Feedback cache unavailable: ${cause instanceof Error ? cause.message : String(cause)}`; }
  const identities = new Map<string, string>();
  return documents.map((document): FeedbackItem => {
    const source = document.metadata.source;
    const warnings = [...cached.warnings];
    let remote: RemoteFeedback | null = null;
    let availability: FeedbackItem['availability'] = 'local';
    if (source !== undefined) {
      const identity = feedbackIdentity(source);
      const prior = identities.get(identity);
      if (prior !== undefined) warnings.push(`Remote identity is also imported by ${prior}; preserved both local documents for manual repair.`);
      else identities.set(identity, document.path);
      remote = cached.items.get(identity)?.remote ?? null;
      availability = remote === null ? 'unavailable' : 'cached';
      if (cacheWarning !== undefined) warnings.push(cacheWarning);
    }
    const features = document.metadata.relations.filter(relation => relation.role === 'spec');
    const triage: FeedbackItem['triage'] = features.length > 0 || document.metadata.relations.length > 0 ? 'linked' : 'pending';
    return { document: issueRecord(document), provider: source?.provider ?? 'local', triage, remote, availability, warnings };
  }).filter(item => matchesFeedback(item, selected));
}
// @concord-end

// @concord-begin
// @concord-implements docs/feature/feedback/use-case/triage-feedback.md#主流程
const fetchConnection = Effect.fn('feedback.readConnection')(function*(root: string, connection: FeedbackConnection, options: FeedbackSyncOptions) {
  const fetched = connection.provider === 'github' && connection.transport === 'gh'
    ? yield* fetchGhFeedback(root, connection, options.url)
    : yield* fetchFeedback(connection, {
    ...(options.url === undefined ? {} : { url: options.url }),
    ...(options.transport === undefined ? {} : { transport: options.transport }),
    ...(options.credential === undefined ? {} : { credential: options.credential }),
    });
  const bound = yield* attempt('feedback.validateFetch', () => assertReturnedConnection(connection, fetched.connection));
  const remote = yield* attempt('feedback.validateItems', () => distinctRemote(fetched.items));
  yield* attempt('feedback.validateScope', () => {
    for (const item of remote.items) {
      if (item.provider !== bound.provider) throw new ConcordError('FeedbackScopeMismatch', 'Provider returned an item for a different provider');
      if (bound.provider === 'linear' && item.provider === 'linear' && item.organizationId !== bound.organizationId) throw new ConcordError('FeedbackScopeMismatch', 'Linear item belongs to a different organization');
    }
  });
  return { bound, fetched, remote };
});

type ConnectionRead = Effect.Success<ReturnType<typeof fetchConnection>>;
type ReadStatus = { readonly id: string; readonly fetched: number } | { readonly id: string; readonly error: string };

function combineReads(reads: readonly ConnectionRead[], batch: boolean) {
  const owners = new Map<string, ConnectionRead>();
  const versions = new Map<string, string>();
  const items = new Map<string, RemoteFeedback>();
  for (const read of reads) {
    for (const item of read.remote.items) {
      const identity = feedbackIdentity(item);
      const version = feedbackTimestampKey(item.updatedAt);
      if (batch) {
        const key = JSON.stringify([identity, version]);
        const payload = digest(comparableRemote(item));
        if (versions.has(key) && versions.get(key) !== payload) throw new ConcordError('FeedbackIdentityConflict', 'Conflicting remote payloads at the same version');
        versions.set(key, payload);
      }
      const prior = items.get(identity);
      if (!prior || version > feedbackTimestampKey(prior.updatedAt)) {
        items.set(identity, item);
        owners.set(identity, read);
      }
    }
  }
  return { owners, items: [...items.values()].sort((a, b) => feedbackIdentity(a).localeCompare(feedbackIdentity(b))) };
}

function publishReads<A extends { readonly connection: FeedbackConnection } | { readonly connections: readonly ReadStatus[] }>(
  root: string, observed: { readonly digest: string }, reads: readonly ConnectionRead[], options: FeedbackSyncOptions, extra: A,
) {
  return Effect.gen(function*() {
    const batch = 'connections' in extra;
    const remote = yield* attempt('feedback.combine', () => combineReads(reads, batch));
    const owners = remote.owners;
    const bindings = new Map(reads.map(read => [read.bound.id, read.bound]));
    const dryRun = options.dryRun ?? false;

    if (options.signal?.aborted) return yield* Effect.fail(new ConcordError('GhCancelled', 'Feedback read was cancelled before publication'));

    const receipt = yield* withRepository(root, (repo) => attempt('feedback.publish', async () => {
      if (options.signal?.aborted) throw new ConcordError('GhCancelled', 'Feedback read was cancelled before publication');
      const current = configSnapshot(repo, reads[0]!.bound.id);
      if (current.digest !== observed.digest) throw new ConcordError('FileChangedSinceRead', `${repo.configSnapshot.path} changed while remote feedback was fetched; retry with the current configuration`);
      for (const { bound } of reads) assertReturnedConnection(configSnapshot(repo, bound.id).connection, bound);
      const documents = loadDocuments(repo);
      const existingSources = new Map<string, string>();
      const ids = new Map(documents.filter((document) => document.metadata.kind === 'issue').map((document) => [document.metadata.id, document.path]));
      for (const document of documents) if (document.metadata.kind === 'issue' && document.metadata.source !== undefined) {
        const identity = feedbackIdentity(document.metadata.source);
        const prior = existingSources.get(identity);
        if (prior !== undefined) throw new ConcordError('FeedbackIdentityConflict', `Remote identity ${identity} is imported by both ${prior} and ${document.path}`);
        existingSources.set(identity, document.path);
      }
      const allocated = new Set<string>();
      const changes: { path: string; before: string | null; after: string | null }[] = [];
      const nextConnections = (repo.config.feedbackConnections ?? []).map((connection) => bindings.get(connection.id) ?? connection);
      if (canonical(nextConnections) !== canonical(repo.config.feedbackConnections ?? [])) {
        const nextConfig = decode(ProjectSchema, { ...repo.config, feedbackConnections: nextConnections }, 'bound feedback configuration');
        changes.push({ path: repo.configSnapshot.path, before: current.source, after: repo.configSnapshot.path === 'concord.config.ts' ? renderTypeScriptConfig(nextConfig) : `${JSON.stringify(nextConfig, null, 2)}\n` });
      }
      for (const item of remote.items) {
        const identity = feedbackIdentity(item);
        if (existingSources.has(identity)) continue;
        const { bound, fetched } = owners.get(identity)!;
        const connectionId = bound.id;
        const importedAt = fetched.fetchedAt;
        let id = importedId(item);
        if (batch && allocated.has(id)) throw new ConcordError('FeedbackIdentityConflict', 'Multiple remote objects claim the same Issue path');
        if (ids.has(id)) id = `${id}-${digest(identity).slice('sha256:'.length, 'sha256:'.length + 12)}`;
        if (ids.has(id)) throw new ConcordError('FeedbackIdentityConflict', `Cannot allocate a unique local issue ID for ${identity}`);
        const path = `docs/issues/${id}.md`;
        const source: FeedbackSource = decode(FeedbackSourceSchema, { ...item, connectionId, importedAt }, `feedback source ${identity}`);
        const metadata: DocumentMeta = {
          format: 'concord.document/v1', id, title: item.title, kind: 'issue', relations: [], source,
        };
        const body = item.body.trim().length > 0 ? item.body : `Imported feedback: ${item.url}`;
        changes.push({ path, before: null, after: renderDocument(metadata, body) });
        allocated.add(id);
        ids.set(id, path);
        existingSources.set(identity, path);
      }
      const receipt = changes.length === 0
        ? { operation: options.url === undefined ? 'feedback-sync' : 'feedback-import', dryRun, changedPaths: [] }
        : (await repo.publish(options.url === undefined ? 'feedback-sync' : 'feedback-import', changes, dryRun));
      return { ...receipt, fetched: reads.reduce((sum, read) => sum + read.fetched.items.length, 0), imported: allocated.size, warnings: reads.flatMap(read => read.remote.warnings), ...extra };
    }), dryRun);
    if (dryRun) return receipt;
    const writer = yield* Effect.serviceOption(FeedbackCacheWriter);
    const warnings = [...receipt.warnings];
    for (const { bound, remote: observation } of reads) {
      const merged = yield* Effect.result(writer._tag === 'Some'
        ? writer.value.merge(root, bound.id, observation.items)
        : mergeLocalFeedbackObservation(root, bound.id, observation.items));
      if (merged._tag === 'Failure') {
        const reason = failure(merged.failure);
        return yield* Effect.fail(new ConcordError('CacheUpdateFailed', 'Documents were committed, but the feedback cache update failed; do not replay the operation', { operationCompleted: true, receipt, reason: { code: reason.code, message: reason.message, ...(reason.details === undefined ? {} : { details: reason.details }) } }));
      }
      warnings.push(...merged.success);
    }
    return { ...receipt, warnings };
  });
}

export const syncFeedback = Effect.fn('feedback.sync')(function*(
  root: string,
  connectionId: string,
  options: FeedbackSyncOptions = {},
): Effect.fn.Return<FeedbackSyncReceipt, ConcordError, Publication | Workspace | Sources | OwnedProcess> {
  const observed = yield* Effect.scoped(Effect.flatMap(openReadRepository(root, { access: 'read', dryRun: true }), repo => attempt('feedback.snapshot', () => repo.snapshot(() => configSnapshot(repo, connectionId)))));
  const read = yield* fetchConnection(root, observed.connection, options);
  return yield* publishReads(root, observed, [read], options, { connection: read.bound });
});

export const syncAllFeedback = Effect.fn('feedback.syncAll')(function*(root: string, options: Omit<FeedbackSyncOptions, 'url'> = {}) {
  const observed = yield* Effect.scoped(Effect.map(openReadRepository(root, { access: 'read', dryRun: true }), repo => ({
    digest: repo.configSnapshot.digest, connections: repo.config.feedbackConnections ?? [],
  })));
  if (!observed.connections.length) return yield* Effect.fail(new ConcordError('FeedbackConnectionNotFound', 'No feedback connections configured'));
  const gh = yield* Semaphore.make(1);
  const results = yield* Effect.forEach(observed.connections, connection => {
    const read = fetchConnection(root, connection, options);
    return Effect.result(connection.provider === 'github' && connection.transport === 'gh' ? gh.withPermits(1)(read) : read);
  }, { concurrency: 4 });
  const reads: ConnectionRead[] = [];
  const connections = results.map((result, index): ReadStatus => {
    const id = observed.connections[index]!.id;
    if (result._tag === 'Failure') return { id, error: result.failure.code };
    if (result.success.remote.warnings.length) return { id, error: 'RemoteIdentityConflict' };
    reads.push(result.success);
    return { id, fetched: result.success.fetched.items.length };
  });
  if (connections.some(item => 'error' in item && item.error === 'RemoteIdentityConflict')) return yield* Effect.fail(new ConcordError('FeedbackIdentityConflict', 'Conflicting payloads within one connection', { connections }));
  if (!reads.length) return yield* Effect.fail(new ConcordError('FeedbackReadFailed', 'All feedback connections failed', { connections }));
  return yield* publishReads(root, observed, reads, options, { connections });
});
// @concord-end

export const mergeLocalFeedbackObservation = Effect.fn('feedback.mergeLocalObservation')((root: string, connectionId: string, items: readonly RemoteFeedback[]) =>
  Effect.scoped(openReadRepository(root, { access: 'read', optimistic: true }).pipe(Effect.flatMap(repo => attempt('feedback.mergeCache', () => repo.snapshot(() => mergeFeedbackCache(repo, connectionId, items)))))));

// @concord-begin
// @concord-implements docs/feature/feedback/use-case/triage-feedback.md#验收
export const checkFeedbackConnection = Effect.fn('feedback.check')(function*(root: string, connectionId: string): Effect.fn.Return<{ readonly connectionId: string; readonly provider: 'github'; readonly transport: 'gh'; readonly target: string; readonly checkedAt: string }, ConcordError, Workspace | Sources | OwnedProcess> {
  const observed = yield* Effect.scoped(Effect.flatMap(openReadRepository(root, { access: 'read', dryRun: true }), repo => attempt('feedback.checkSnapshot', () => repo.snapshot(() => configSnapshot(repo, connectionId)))));
  if (observed.connection.provider !== 'github' || observed.connection.transport !== 'gh') return yield* Effect.fail(new ConcordError('FeedbackCheckUnsupported', 'Connection checks are available only for GitHub CLI connections'));
  return yield* checkGhConnection(root, observed.connection);
});
// @concord-end
