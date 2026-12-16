// @concord-file
// @concord-implements docs/feature/feedback/cli.md
// @concord-implements docs/feature/feedback/use-case/triage-feedback.md
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { setExitCode } from './invocation.ts';
import { syncAllFeedback, syncFeedback } from "../../domain/feedback/index.ts";
import { FeedbackConnectionSchema } from "../../model/index.ts";
import { setConfig, showConfig } from "../../app/index.ts";
import { documentShow } from "../../app/index.ts";
import { ConcordError, decode } from "../../model/index.ts";
import { executeViewAction } from "../../app/index.ts";
import { root, text, optional, id, emit, sync, cached, viewRoot } from "./cli-base.ts";
import { withRepo, withQuery } from "./cli-repository.ts";
import { feedbackFilters, selectedFeedbackFilters } from "./cli-feedback-flags.ts";

const retiredFeedback = (name: string, replacement: string) => Command.make(name, {}, () => sync(() => { throw new ConcordError('CommandRetired', `Use ${replacement}`, { command: `concord feedback ${name}`, replacement }); })).pipe(Command.withDescription(`Use ${replacement} to maintain an Issue.`));

const feedbackConnection = Command.make('connection').pipe(Command.withDescription('Configure feedback providers; GitHub CLI mode reuses the server machine login.'), Command.withSubcommands([
  Command.make('list', {}, () => withQuery({ name: 'feedback.connection.list', input: {} })),
  Command.make('add', {
    id: text('id'),
    provider: Flag.Literals('provider', ['github', 'linear']),
    transport: Flag.Literals('transport', ['api', 'gh']).pipe(Flag.optional),
    credentialEnv: optional('credential-env'),
    owner: optional('owner'),
    repo: optional('repo'),
    team: optional('team'),
  }, args => withRepo((local, settings) => sync(async () => {
    const owner = Option.getOrUndefined(args.owner), repo = Option.getOrUndefined(args.repo), team = Option.getOrUndefined(args.team);
    const transport = Option.getOrUndefined(args.transport) ?? 'api';
    const credentialEnv = Option.getOrUndefined(args.credentialEnv);
    if (args.provider === 'github' && (owner === undefined || repo === undefined || team !== undefined)) throw new ConcordError('InvalidOption', 'GitHub connections require --owner and --repo and do not accept --team');
    if (args.provider === 'linear' && (team === undefined || owner !== undefined || repo !== undefined)) throw new ConcordError('InvalidOption', 'Linear connections require --team and do not accept --owner or --repo');
    if (args.provider === 'linear' && transport !== 'api') throw new ConcordError('InvalidOption', 'Linear does not support CLI transport');
    if (transport === 'gh' && credentialEnv !== undefined) throw new ConcordError('InvalidOption', 'GitHub CLI connections reject --credential-env');
    if (transport === 'api' && credentialEnv === undefined) throw new ConcordError('InvalidOption', 'API connections require --credential-env');
    const connection = decode(FeedbackConnectionSchema, args.provider === 'github'
      ? transport === 'gh' ? { id: args.id, provider: args.provider, transport: 'gh', owner, repo } : { id: args.id, provider: args.provider, credentialEnv, owner, repo }
      : { id: args.id, provider: args.provider, credentialEnv, team }, 'feedback connection');
    const current = showConfig(local);
    if ((current.config.feedbackConnections ?? []).some(item => item.id === connection.id)) throw new ConcordError('FeedbackConnectionExists', `Feedback connection ${connection.id} already exists`);
    return (await setConfig(local, { ...current.config, feedbackConnections: [...(current.config.feedbackConnections ?? []), connection] }, current.digest, settings.dryRun));
  }))),
  Command.make('check', { id }, args => Effect.gen(function* () {
    const settings = yield* root;
    if (settings.dryRun) return yield* Effect.fail(new ConcordError('InvalidOption', 'feedback connection check does not accept --dry-run'));
    const result = yield* executeViewAction((yield* viewRoot(settings)), { action: 'feedback.check', connection: args.id });
    yield* emit(result, settings.json);
  })),
  Command.make('remove', { id }, args => withRepo((local, settings) => sync(async () => {
    const current = showConfig(local);
    const connections = current.config.feedbackConnections ?? [];
    if (!connections.some(connection => connection.id === args.id)) throw new ConcordError('FeedbackConnectionNotFound', `No feedback connection has ID ${args.id}`);
    return (await setConfig(local, { ...current.config, feedbackConnections: connections.filter(connection => connection.id !== args.id) }, current.digest, settings.dryRun));
  }))),
]));

const feedbackSync = Command.make('sync', { connection: optional('connection'), all: Flag.Boolean('all').pipe(Flag.withDefault(false)) }, args => Effect.gen(function*() {
  const settings = yield* root;
  const connection = Option.getOrUndefined(args.connection);
  if (args.all === (connection !== undefined)) return yield* Effect.fail(new ConcordError('InvalidOption', 'Specify exactly one of --connection or --all'));
  const directory = yield* viewRoot(settings);
  if (connection === undefined) {
    const batch = yield* syncAllFeedback(directory, { dryRun: settings.dryRun });
    if (batch.connections.some(item => 'error' in item)) yield* setExitCode(1);
    return yield* emit(batch, settings.json);
  }
  const receipt = yield* syncFeedback(directory, connection, { dryRun: settings.dryRun });
  yield* emit(receipt, settings.json);
})).pipe(Command.withDescription('Synchronize one --connection or read all configured sources with --all.'));

const feedbackImport = Command.make('import', { url: Argument.String('url'), connection: text('connection') }, args => Effect.gen(function*() {
  const settings = yield* root;
  const receipt = yield* syncFeedback((yield* viewRoot(settings)), args.connection, { url: args.url, dryRun: settings.dryRun });
  yield* emit(receipt, settings.json);
}));

const feedback = Command.make('feedback').pipe(Command.withDescription('Connect external feedback sources and import observations as local Issues.'), Command.withSubcommands([
  Command.make('list', feedbackFilters, args => withQuery({ name: 'feedback.list', input: { filter: selectedFeedbackFilters(args) } })),
  Command.make('show', { id }, args => withQuery({ name: 'feedback.show', input: { id: args.id } })),
  feedbackSync,
  feedbackImport,
  feedbackConnection,
]));

export { feedback };
