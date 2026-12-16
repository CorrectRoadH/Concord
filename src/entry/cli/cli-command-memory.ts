// @concord-file
// @concord-implements docs/feature/local-sdlc/use-case/recall-and-maintain-memory.md
import { Effect } from 'effect';
import { executeViewAction, linkMemory } from '../../app/index.ts';
import { Command, Argument } from "effect/cli";
import { emit, id, root, sync, viewRoot } from "./cli-base.ts";
import { withRepo, withQuery } from "./cli-repository.ts";
export const memory = Command.make('memory').pipe(Command.withDescription('Search reusable experience and link it to Spec.'), Command.withSubcommands([
  Command.make('show', { id }, args => Effect.gen(function*() {
    const settings = yield* root;
    yield* emit(yield* executeViewAction(yield* viewRoot(settings), { action: 'memory.show', id: args.id }), settings.json);
  })).pipe(Command.withDescription('Read one nmem record by ID or qualified reference.')),
  Command.make('search', { query: Argument.String('query') }, args => withQuery({ name: 'memory.search', input: { query: args.query } })),
  Command.make('link', { id, target: Argument.String('target') }, args => withRepo((repo,s) => sync(async () => (await linkMemory(repo,args.id,args.target,'supports',s.dryRun))))),
]));
