import { repositoryRuntime } from '../base/workspace/index.ts';
import { unlinkedTests } from './unlinked-tests.ts';
import { analysisView } from "./analysis-view.ts";
import type { AnalysisView } from "../model/index.ts";
import { findDocument } from "../domain/documents/index.ts";
import { ConcordError, documentTitle, type DocumentRecord, type Repository } from "../model/index.ts";
import { packagePageKind } from '../model/index.ts';
import { packagePagePaths, statechartOutputRoots } from '../domain/documents/index.ts';
import { TASTE_PATH, showTaste } from "../domain/taste/index.ts";
import type { referenceResolver } from "../domain/documents/index.ts";
import { documentMarkdownProjection, extractSteps } from "../domain/documents/index.ts";
import type { buildTrace } from "../domain/trace/index.ts";
import { buildUnderSnapshot } from "../domain/trace/index.ts";
import { requireValidTrace } from "../domain/trace/index.ts";
import type { RelationshipKind } from "../domain/trace/index.ts";

/** Derivation and its temporary resolver share the graph's source snapshot. */
export async function deriveTrace<A>(repo: Repository, cache: 'use' | 'off', strict: boolean, derive: (trace: Awaited<ReturnType<typeof buildTrace>>, references: ReturnType<typeof referenceResolver>) => A | Promise<A>): Promise<A> {
  const read = async () => {
    const { trace, references } = (await buildUnderSnapshot(repo, cache, {}));
    if (strict) requireValidTrace(trace);
    const result = await derive(trace, references);
    const rechecked = references.verify();
    trace.findings.push(...rechecked.filter(finding => !trace.findings.some(previous => previous.code === finding.code && previous.path === finding.path && previous.message === finding.message)));
    trace.complete = trace.complete && trace.findings.every(finding => finding.code === 'UnknownPageKind');
    if (strict) requireValidTrace(trace);
    return result;
  };
  return repo.snapshot === undefined ? (await read()) : repo.snapshot(read);
}

export const pathOf = (ref: string) => ref.split('#')[0]!;

/** An owner skipped by the inventory reports why, instead of looking absent. */
export function findTraced(trace: Awaited<ReturnType<typeof buildTrace>>, selector: string, kind?: DocumentRecord['metadata']['kind']): DocumentRecord {
  try { return findDocument(trace.documents, selector, kind); }
  catch (cause) {
    const skipped = cause instanceof ConcordError && cause.code === 'DocumentNotFound' ? trace.findings.find(finding => finding.path === selector && ['InvalidData', 'InvalidPlacement'].includes(finding.code)) : undefined;
    if (skipped !== undefined) throw new ConcordError(skipped.code, skipped.message);
    throw cause;
  }
}

/** Pages outside every package, such as docs/architecture.md, have no owner. */
export function pageOwner(references: ReturnType<typeof referenceResolver>, page: string): string | undefined {
  try { return references.resolve(page).path; } catch { return undefined; }
}

// @concord-code
// @concord-implements docs/feature/local-sdlc/use-case/review-traceability.md#show
export function belongsTo(references: ReturnType<typeof referenceResolver>, trace: Awaited<ReturnType<typeof buildTrace>>, selectedPaths: ReadonlySet<string>, ref: string): boolean {
  if (ref.startsWith('nmem:')) return false;
  if (pathOf(ref) === TASTE_PATH) return selectedPaths.has(TASTE_PATH);
  try {
    const owner = references.resolve(ref);
    return selectedPaths.has(owner.path) || (owner.metadata.kind === 'use-case' && selectedPaths.has(owner.metadata.feature));
  } catch (cause) {
    // Findings retain missing/malformed endpoints. Partial displays must not
    // turn one unresolved edge into a failure to inspect a healthy subject.
    if (!trace.complete && cause instanceof ConcordError && ['ReferenceNotFound', 'InvalidReferenceTarget', 'AnchorNotFound', 'InvalidReference', 'InvalidData', 'InvalidPlacement'].includes(cause.code)) return false;
    throw cause;
  }
}

// @concord-code
// @concord-implements docs/feature/local-sdlc/use-case/review-traceability.md#show
export async function traceShow(repo: Repository, selector: string, cache: 'use' | 'off' = 'use') {
  return (await deriveTrace(repo, cache, true, async (trace, references) => (await traceShowValue(repo, trace, references, selector))));
}


// @concord-code
// @concord-implements docs/feature/local-sdlc/use-case/review-traceability.md#show
export async function traceShowValue(repo: Repository, trace: Awaited<ReturnType<typeof buildTrace>>, references: ReturnType<typeof referenceResolver>, selector: string) {
    const document = findTraced(trace, selector);
    const relatedPaths = new Set([document.path]);
    if (document.metadata.kind === 'feature') for (const doc of trace.documents) if (doc.metadata.kind === 'use-case' && pathOf(doc.metadata.feature) === document.path) relatedPaths.add(doc.path);
    const incoming = trace.edges.filter(e => e.relation !== 'taste' && belongsTo(references, trace, relatedPaths, e.to));
    for (const edge of incoming) relatedPaths.add(pathOf(edge.to));
    const outgoing = trace.edges.filter(e => relatedPaths.has(e.from) || (e.relation === 'taste' && relatedPaths.has(pageOwner(references, e.from) ?? '')));
    const ids = new Set(incoming.filter(e => e.from.startsWith('case:')).map(e => e.from.slice(5)));
    const codeIds = new Set(incoming.filter(e => e.from.startsWith('code:')).map(e => e.from.slice(5)));
    const codeDeclarations = trace.codeDeclarations.filter(c => codeIds.has(c.id)).map(c => ({ ...c, matchedContracts: c.contracts.filter(ref => belongsTo(references, trace, relatedPaths, ref)) }));
    const analysis = (await analysisView(repo, trace.annotations.cases.filter(c => ids.has(c.id)), trace.codeDeclarations, trace.documents, references));
    const groups: Awaited<ReturnType<typeof stepGroups>>[] = [];
    for (const doc of trace.documents.filter(doc => doc.metadata.kind === 'use-case' && relatedPaths.has(doc.path))) groups.push(await stepGroups(repo, trace, doc, analysis));
    return { operation: 'trace-show', subject: document, relatedPaths: [...relatedPaths], incoming, outgoing, tests: trace.annotations.cases.filter(c => ids.has(c.id)), codeDeclarations, stepGroups: groups, cache: trace.annotations.cache, analysis };
}


// @concord-code
// @concord-implements docs/feature/local-sdlc/use-case/link-tests-to-steps.md#步骤分组输出
export async function stepGroups(repo: Repository, trace: Awaited<ReturnType<typeof buildTrace>>, document: DocumentRecord, suppliedAnalysis?: AnalysisView) {
  const analysis = suppliedAnalysis ?? await analysisView(repo, trace.annotations.cases, trace.codeDeclarations, trace.documents);
  const extracted = extractSteps(document.path, repo.read(document.path)!, repositoryRuntime(repo));
  const group = (ref: string) => {
    const tests = trace.annotations.cases.filter(item => item.status === 'active' && item.contract === ref);
    const ids = new Set(tests.map(test => test.id));
    return { ref, tests, codeDeclarations: trace.codeDeclarations.filter(item => item.contracts.includes(ref)), relevance: analysis.relevance.filter(item => ids.has(item.testId)) };
  };
  const steps = extracted.steps.map(step => {
    const relationships = group(`${document.path}#${step.id}`);
    return { ...step, ...relationships, testCount: relationships.tests.length, codeCount: relationships.codeDeclarations.length };
  });
  const ids = new Set(steps.map(step => step.ref));
  const other = [...new Set(trace.edges.map(edge => edge.to).filter(ref => ref.startsWith(`${document.path}#`) && !ids.has(ref)))];
  const wholeUseCase = group(document.path), nonStepAnchors = other.map(group);
  const relevance = [...steps, wholeUseCase, ...nonStepAnchors].flatMap(group => group.relevance);
  const result = relevance.some(item => item.relevance.verdict === 'observed') ? 'observed' as const : 'not-observed' as const;
  const gaps = [...new Set(relevance.flatMap(item => item.relevance.gaps))].sort();
  return { path: document.path, steps, lists: extracted.lists, wholeUseCase, nonStepAnchors, unassociatedSteps: steps.filter(step => step.tests.length === 0 && step.codeDeclarations.length === 0).map(step => step.ref), observation: { result, gaps: relevance.length ? gaps : ['NoAnalyzer'] } };
}


// @concord-code
// @concord-implements docs/feature/local-sdlc/use-case/inspect-relationship-gaps.md#list-gaps
export async function traceGaps(repo: Repository, cache: 'use' | 'off' = 'use') {
  return (await deriveTrace(repo, cache, true, (trace, references) => traceGapsValue(repo, trace, references)));
}


// @concord-code
// @concord-implements docs/feature/local-sdlc/use-case/inspect-relationship-gaps.md#list-gaps
export function traceGapsValue(repo: Repository, trace: Awaited<ReturnType<typeof buildTrace>>, references: ReturnType<typeof referenceResolver>) {
    const tested = new Set<string>();
    const ownerCounts = new Map<string, { code: number; test: number }>();
    const pageCounts = new Map<string, { code: number; test: number }>();
    const increment = (counts: Map<string, { code: number; test: number }>, path: string, kind: RelationshipKind) => {
      const value = counts.get(path) ?? { code: 0, test: 0 };
      value[kind]++;
      counts.set(path, value);
    };
    for (const edge of trace.edges) {
      const kind = edge.relation === 'implements' ? 'code' : edge.relation === 'contract' ? 'test' : undefined;
      if (kind === undefined) continue;
      const owner = references.resolve(edge.to);
      if (kind === 'test') tested.add(edge.to);
      increment(ownerCounts, owner.path, kind);
      if (owner.metadata.kind === 'use-case' && owner.metadata.feature !== owner.path) increment(ownerCounts, owner.metadata.feature, kind);
      increment(pageCounts, pathOf(edge.to), kind);
    }
    const gap = (counts: { readonly code: number; readonly test: number }): readonly RelationshipKind[] => [
      ...(counts.code === 0 ? ['code' as const] : []),
      ...(counts.test === 0 ? ['test' as const] : []),
    ];
    const contracts = trace.documents.flatMap(document => {
      if (document.metadata.kind !== 'feature' && document.metadata.kind !== 'use-case') return [];
      const counts = ownerCounts.get(document.path) ?? { code: 0, test: 0 };
      const missing = gap(counts);
      return missing.length === 0 ? [] : [{ path: document.path, title: document.metadata.title, missing, relationships: counts }];
    });
    const featureAnchors = trace.documents.filter(doc => doc.metadata.kind === 'feature').map(doc => doc.path).sort().flatMap(path => {
      const projection = documentMarkdownProjection(path, repo.read(path)!, repositoryRuntime(repo));
      return projection.featureAnchors.flatMap(({ id, aliases }) => {
        const ref = `${path}#${id}`;
        return tested.has(ref) || aliases.some(alias => tested.has(`${path}#${alias}`)) ? [] : [{ ref }];
      });
    });
    const outputs = statechartOutputRoots(repo);
    const cliPages = trace.documents.flatMap(document => {
      if (document.metadata.kind !== 'feature') return [];
      const paths = packagePagePaths(repo, document.path, outputs);
      return [...paths].sort().flatMap(path => {
        if (packagePageKind(document.path, path, paths) !== 'cli') return [];
        const counts = pageCounts.get(path) ?? { code: 0, test: 0 };
        const missing = gap(counts);
        return missing.length === 0 ? [] : [{ path, feature: document.path, title: document.metadata.title, missing, relationships: counts }];
      });
    });
    const native = unlinkedTests(repo, trace.annotations.cases);
    return {
      operation: 'trace-gaps',
      semantics: 'missing-explicit-relationships-not-coverage',
      limitations: ['Only documented CLI pages are discoverable; undocumented commands require a product-owned inventory.', ...native.limitations],
      ...(native.unlinkedTests === undefined ? {} : { unlinkedTests: native.unlinkedTests }),
      contracts,
      featureAnchors,
      cliPages,
      unmarkedLists: trace.documents.filter(doc => doc.metadata.kind === 'use-case').flatMap(doc => {
        const lists = extractSteps(doc.path, repo.read(doc.path)!, repositoryRuntime(repo)).lists.filter(list => list.marked < list.items);
        return lists.length ? [{ path: doc.path, lists }] : [];
      }),
      cache: trace.annotations.cache,
      codeCache: trace.codeCache,
    };
}


// @concord-code
// @concord-implements docs/feature/local-sdlc/use-case/review-traceability.md#show
export async function documentShow(repo: Repository, selector: string, kind: DocumentRecord['metadata']['kind'], cache: 'use' | 'off' = 'use') {
  const { trace, document, useCases, incoming, outgoing, testIds, codeIds, pages } = (await deriveTrace(repo, cache, false, (trace, references) => {
    const document = findTraced(trace, selector, kind);
    const useCases = kind === 'feature' ? trace.documents.filter(candidate => candidate.metadata.kind === 'use-case' && pathOf(candidate.metadata.feature) === document.path) : [];
    const relatedPaths = new Set([document.path, ...useCases.map(candidate => candidate.path)]);
    const incoming = trace.edges.filter(edge => edge.relation !== 'taste' && belongsTo(references, trace, relatedPaths, edge.to));
    const testIds = new Set(incoming.filter(edge => edge.from.startsWith('case:')).map(edge => edge.from.slice(5)));
    const codeIds = new Set(incoming.filter(edge => edge.from.startsWith('code:')).map(edge => edge.from.slice(5)));
    const outgoing = trace.edges.filter(edge => relatedPaths.has(edge.from) || (edge.relation === 'taste' && relatedPaths.has(pageOwner(references, edge.from) ?? '')));
    const paths = ['feature', 'engineering', 'roadmap'].includes(kind) ? packagePagePaths(repo, document.path) : new Set<string>();
    const pages = ['feature', 'engineering', 'roadmap'].includes(kind) ? [...paths].filter(path => /\.mdx?$/u.test(path)).sort().map(path => ({
      path,
      kind: packagePageKind(document.path, path, paths, repo.config.pageKinds),
      name: documentTitle(path, repo.read(path) ?? ''),
    })) : undefined;
    return { trace, document, useCases, incoming, outgoing, testIds, codeIds, pages };
  }));
  return {
    operation: `${kind}-show`,
    document: { path: document.path, metadata: document.metadata, digest: document.digest },
    ...(pages === undefined ? {} : { pages }),
    ...(kind === 'feature' ? { useCases: useCases.map(candidate => ({ path: candidate.path, metadata: candidate.metadata, digest: candidate.digest })) } : {}),
    incoming,
    outgoing,
    tests: trace.annotations.cases.filter(testCase => testIds.has(testCase.id)),
    codeDeclarations: trace.codeDeclarations.filter(declaration => codeIds.has(declaration.id)),
    complete: trace.complete,
    findings: trace.findings,
  };
}

// @concord-code
// @concord-implements docs/feature/local-sdlc/use-case/review-traceability.md#render
export async function renderReview(repo: Repository, selector: string | undefined, cache: 'use' | 'off' = 'use'): Promise<string> {
  return (await deriveTrace(repo, cache, true, async (trace, references) => (await renderReviewValue(repo, trace, references, selector)).segments.map(segment => 'text' in segment ? segment.text : showTaste(repo).body.trimEnd()).join('')));
}


// @concord-code
// @concord-implements docs/feature/local-sdlc/use-case/review-traceability.md#render
export async function renderReviewValue(repo: Repository, trace: Awaited<ReturnType<typeof buildTrace>>, references: ReturnType<typeof referenceResolver>, selector: string | undefined) {
    const docs: readonly DocumentRecord[] = selector ? [findTraced(trace, selector)] : trace.documents;
    const selectedPaths = new Set(docs.map(d => d.path));
    const cases = selector ? trace.annotations.cases.filter(c => belongsTo(references, trace, selectedPaths, c.contract) || c.issues.some(r => belongsTo(references, trace, selectedPaths, r))) : trace.annotations.cases;
    const codes = selector ? trace.codeDeclarations.filter(c => c.contracts.some(ref => belongsTo(references, trace, selectedPaths, ref))) : trace.codeDeclarations;
    const segments: ({ text: string } | { taste: { path: string; digest: string } })[] = [];
    const lines = ['# Concord review', '', 'This is local review material. Code declarations describe implementation associations, not completion or test coverage. Test annotations describe ownership; command evidence does not prove native case coverage.', '', '## Taste', ''];
    if (repo.read('docs/taste.md') === undefined) lines.push('- Not configured. Create docs/taste.md to enable taste checks.');
    else {
      const taste = showTaste(repo);
      lines.push(`- ${taste.digest}. Structural validity is not semantic compliance.`, '');
      segments.push({ text: `${lines.join('\n')}\n` }, { taste: { path: taste.path, digest: taste.digest } });
      lines.length = 0;
      lines.push('');
      const clauses = new Map(taste.entries.map(clause => [clause.id, clause.title]));
      const selected = trace.tasteReferences.filter(reference => !selector || selectedPaths.has(reference.path) || selectedPaths.has(pageOwner(references, reference.path) ?? ''));
      for (const clause of [...new Set(selected.map(reference => reference.entry))]) {
        lines.push(`- ${clause === 'general' ? clauses.get(clause) ?? 'general' : clause.toUpperCase()} ${clause === 'general' ? '' : clauses.get(clause) ?? ''}`.trimEnd());
        for (const reference of selected.filter(item => item.entry === clause)) lines.push(`  - [${reference.path}:${reference.line}](${reference.path}#L${reference.line}) → [${reference.entry}](${TASTE_PATH}#${reference.entry})`);
      }
    }
    lines.push('', '## Contracts and decisions', '');
    for (const d of docs.filter(d => d.metadata.kind !== 'memory' && d.metadata.kind !== 'issue')) lines.push(`- [${d.metadata.title}](${d.path}) — ${d.metadata.kind}`);
    lines.push('', '## Code declarations', '');
    for (const c of codes) lines.push(`- **${c.symbol ?? `${c.file}:${c.line}–${c.endLine}`}** — [${c.file}:${c.line}–${c.endLine}](${c.file}#L${c.line}); ${c.scope}`, ...c.contracts.map(ref => `  - Implements: [${ref}](${ref})`));
    lines.push('', '## Test declarations', '');
    for (const c of cases) lines.push(`- **${c.id}** — [${c.file}:${c.line}](${c.file}#L${c.line}); ${c.status}${c.skipped ? ', skipped/todo' : ''}; contract: [${c.contract}](${c.contract})`, ...c.issues.map(r => `  - Regression: [${r}](${r})`));
    const analysis = (await analysisView(repo, cases, trace.codeDeclarations, trace.documents, references));
    for (const doc of trace.documents.filter(doc => doc.metadata.kind === 'use-case' && (!selector || selectedPaths.has(doc.path) || doc.metadata.kind === 'use-case' && selectedPaths.has(doc.metadata.feature)))) {
      const groups = (await stepGroups(repo, trace, doc, analysis));
      lines.push(`## Use Case steps: ${doc.path}`, '', 'Declarations are associations, not execution or coverage. Dependency observations below describe this review snapshot.', '');
      for (const group of [...groups.steps, groups.wholeUseCase, ...groups.nonStepAnchors]) {
        const label = group.ref === doc.path ? 'Whole Use Case' : groups.nonStepAnchors.includes(group) ? 'Non-step anchor' : 'Step';
        lines.push(`### ${label}: ${group.ref}`, ...group.tests.map(item => `- Test: ${item.id} (${item.file}:${item.line})`), ...group.codeDeclarations.map(item => `- Code: ${item.id} (${item.file}:${item.line})`));
        for (const item of group.relevance) lines.push(`- Dependency intersection for ${item.testId}: ${item.message}; scope=${item.scope}; gaps=${item.relevance.gaps.join(', ')}`);
        if (!group.tests.length && !group.codeDeclarations.length) lines.push('- No associated declarations.');
        lines.push('');
      }
    }
    lines.push('', '## Engineering memory', '');
    const memoryPaths = new Set(cases.flatMap(c => c.issues.map(pathOf)));
    for (const d of trace.documents) if (d.metadata.kind === 'memory' && (!selector || selectedPaths.has(d.path) || memoryPaths.has(d.path))) {
      const m = d.metadata;
      lines.push(`- [${m.title}](${d.path})`);
    }
    lines.push('', '## Local feedback and observations', '');
    for (const d of docs) if (d.metadata.kind === 'issue') lines.push(`- [${d.metadata.title}](${d.path}) — pending (local document; Concord never mutates the remote provider)`);
    segments.push({ text: `${lines.join('\n')}\n` });
    return { segments };
}


/** Separates edit drift from diagnostics that still invalidate the query. */
// @concord-code
// @concord-implements docs/feature/local-data-engine/use-case/query-asynchronous-projections.md
export function siftQueryDrift(trace: Awaited<ReturnType<typeof buildTrace>>) {
  const drift = trace.findings.filter(finding => finding.code === 'SourceChanged' || finding.code === 'CodeSourceChanged');
  const unknown: 'code'[] = trace.codeRelationsUnknown ? ['code'] : [];
  trace.findings = trace.findings.filter(finding => !drift.includes(finding));
  // Only drift can explain an incomplete trace here; other incompleteness is retained.
  if (drift.length > 0) trace.complete = trace.inventoryComplete && trace.findings.length === 0;
  return { files: drift.map(finding => finding.path), unknown };
}


/** Called inside observeProjection: nested source snapshots never verify the outer observation. */
export async function scanQueryValue(repo: Repository, query: readonly string[]) {
  const { trace, references } = (await buildUnderSnapshot(repo, 'off', {}));
  const initial = siftQueryDrift(trace);
  requireValidTrace(trace);
  const value = query[0] === 'review' ? (await renderReviewValue(repo, trace, references, query[1]))
    : query[1] === 'show' ? (await traceShowValue(repo, trace, references, query[2]!)) : traceGapsValue(repo, trace, references);
  trace.findings.push(...references.verify());
  const final = siftQueryDrift(trace);
  requireValidTrace(trace);
  return { value, complete: trace.complete, files: [...initial.files, ...final.files], unknown: [...new Set([...initial.unknown, ...final.unknown])] };
}
