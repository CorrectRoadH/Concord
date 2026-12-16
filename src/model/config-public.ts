/**
 * Dependency-free type surface for statically authored concord.config.ts files.
 * Keep this structural declaration independent from Effect so a consumer does
 * not need Concord's own compiler lib settings merely to type-check its config.
 */
export type FeedbackConnection =
  | { readonly id: string; readonly provider: 'github'; readonly credentialEnv: string; readonly owner: string; readonly repo: string; readonly repositoryId?: string }
  | { readonly id: string; readonly provider: 'linear'; readonly credentialEnv: string; readonly team: string; readonly organizationId?: string; readonly teamId?: string };

export interface TestAdapter {
  readonly id: string;
  readonly include: readonly [string, ...string[]];
  readonly builtin?: 'node-test' | 'vitest' | 'pytest' | 'go' | 'cargo';
  readonly argv?: readonly [string, ...string[]];
  readonly implementationFiles?: readonly string[];
  readonly inputRoots?: readonly string[];
  readonly frameworkVersion?: string;
  readonly lockFiles?: readonly string[];
  readonly envNames?: readonly string[];
  readonly collectTimeoutMs?: number;
  readonly wallTimeoutMs?: number;
  readonly budgets?: { readonly responseBytes?: number; readonly outputBytes?: number; readonly cases?: number; readonly invocations?: number; readonly reportFiles?: number; readonly reportFileBytes?: number; readonly reportBytes?: number };
}

export interface ProjectConfig {
  readonly testRoots?: readonly string[];
  readonly sourceRoots?: readonly string[];
  readonly languageServers?: readonly LanguageServer[];
  /** Repository-relative files or directory subtrees excluded from automatic code/test discovery; no globs. */
  readonly sourceIgnore?: readonly string[];
  readonly pageKinds?: readonly { readonly name: string; readonly question: string; readonly category: 'behavior' | 'implementation' }[];
  readonly p5?: { readonly libraries: readonly string[] };
  readonly testAdapters?: readonly TestAdapter[];
  readonly docsWork?: {
    readonly sharedPaths?: readonly string[];
  };
  readonly memory?: { readonly provider: 'local' } | { readonly provider: 'nmem'; readonly service: string; readonly spaceId: string; readonly projectLabel: string };
  readonly feedbackConnections?: readonly FeedbackConnection[];

}

/** Declarative profiles select only built-in lexical and range policies. */
export interface LanguageServer {
  readonly id: string;
  readonly languageId: string;
  readonly extensions: readonly [string, ...string[]];
  readonly argv: readonly [string, ...string[]];
  readonly cwd: string;
  readonly initializationOptions: Readonly<Record<string, unknown>>;
  readonly implementationFiles: readonly [string, ...string[]];
  readonly sourceFiles: readonly string[];
  readonly environment?: readonly ('PATH' | 'LANG' | 'LC_ALL' | 'TZ' | 'TMPDIR' | 'SYSTEMROOT')[];
  readonly budgets: Partial<Readonly<Record<'totalMs' | 'requestMs' | 'outputBytes' | 'messageBytes' | 'messages' | 'requests' | 'concurrency' | 'files' | 'symbols' | 'nodes' | 'depth', number>>>;
  readonly profile: {
    readonly version: string;
    readonly serverVersion: string;
    readonly commentPrefixes: readonly [('#' | '//' | '--' | ';'), ...('#' | '//' | '--' | ';')[]];
    readonly declarationKinds: readonly [number, ...number[]];
    readonly symbolShape: 'document-symbol';
    readonly decorators: 'none' | 'at-line';
    readonly leadingComments: boolean;
    readonly readiness: { readonly kind: 'none' } | { readonly kind: 'progress'; readonly token: string };
    readonly positionEncodings: readonly [('utf-16' | 'utf-8' | 'utf-32'), ...('utf-16' | 'utf-8' | 'utf-32')[]];
  };
}
