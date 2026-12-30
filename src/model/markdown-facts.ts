// @concord-file
// @concord-implements docs/feature/local-sdlc/format.md#feature-性质锚点
// @concord-implements docs/feature/local-sdlc/use-case/link-tests-to-steps.md#主流程
import type { Nodes, ListItem, Paragraph, Root } from "mdast";
import { DOCUMENT_NAME_PATTERN } from "./document-name.ts";
import type { Finding } from "./shared.ts";

export interface UseCaseStep { readonly id: string; readonly ordinal: number; readonly line: number; readonly endLine: number; readonly listOrdinal: number }
export interface RootOrderedList { readonly ordinal: number; readonly line: number; readonly endLine: number; readonly items: number; readonly marked: number }
export interface StepMarkerRange { readonly line: number; readonly startColumn: number; readonly endColumn: number }

export function markdownAnchor(line: string): string | undefined {
  const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/u.exec(line)?.[1];
  if (heading === undefined) return undefined;
  const explicit = /\s+\{#([^{}\s]+)\}\s*$/u.exec(heading)?.[1];
  if (explicit !== undefined) return DOCUMENT_NAME_PATTERN.test(explicit) ? explicit : undefined;
  if (heading.includes('{#')) return undefined;
  return heading.toLocaleLowerCase().replace(/[^\p{Letter}\p{Number}\s-]/gu, '').replace(/\s/gu, '-');
}

export function headingAnchorsFromTree(source: string, tree: Root): ReadonlySet<string> {
  return headingFacts(source, tree).anchors;
}

export function headingFacts(source: string, tree: Root, featurePath?: string) {
  const anchors = new Set<string>();
  const ids = new Map<string, number>();
  const aliasCounts = new Map<string, number>();
  const properties: { id: string; line: number; aliases: string[] }[] = [];
  const findings: Finding[] = [];
  let inProperties = false;
  const visit = (node: Nodes, rootChild: boolean): void => {
    if (node.type !== 'heading') {
      if ('children' in node) node.children.forEach(child => visit(child, false));
      return;
    }
    const raw = source.slice(node.position!.start.offset, node.position!.end.offset);
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/u.exec(raw)?.[1];
    const title = heading?.replace(/\s+\{#[^{}\s]+\}\s*$/u, '');
    if (rootChild && node.depth <= 2) inProperties = node.depth === 2 && (title === '性质' || title === 'Properties');
    if (title === undefined) return;
    const slug = markdownAnchor(`## ${title}`);
    const aliases = slug === undefined ? [] : [...new Set([slug, slug.replace(/-+/gu, '-').replace(/^-+|-+$/gu, '')])];
    for (const alias of aliases) {
      anchors.add(alias);
      if (featurePath !== undefined) aliasCounts.set(alias, (aliasCounts.get(alias) ?? 0) + 1);
    }
    const id = /\s+\{#([^{}\s]+)\}\s*$/u.exec(heading!)?.[1];
    if (id === undefined || !DOCUMENT_NAME_PATTERN.test(id)) return;
    anchors.add(id);
    if (featurePath === undefined) return;
    ids.set(id, (ids.get(id) ?? 0) + 1);
    if (rootChild && inProperties && node.depth === 3) properties.push({ id, line: node.position!.start.line, aliases });
  };
  tree.children.forEach(child => visit(child, true));
  const featureAnchors = properties.map(({ id, line, aliases }) => {
    if (ids.get(id)! > 1) findings.push({ code: 'DuplicateAnchor', path: featurePath!, line, message: `Feature property ID ${id} is not unique` });
    return { id, aliases: aliases.filter(alias => !ids.has(alias) && aliasCounts.get(alias) === 1) };
  });
  return { anchors, featureAnchors, findings };
}

export function inlineLinksFromTree(tree: Root): { readonly url: string; readonly line: number }[] {
  const links: { url: string; line: number }[] = [];
  const visit = (node: Nodes): void => {
    if (node.type === 'link') links.push({ url: node.url, line: node.position?.start.line ?? 1 });
    if ('children' in node) node.children.forEach(visit);
  };
  visit(tree);
  return links;
}
export interface StepItem { readonly item: ListItem; readonly paragraph: Paragraph; readonly listOrdinal: number; readonly marker?: { readonly id: string; readonly start: number; readonly end: number; readonly range: StepMarkerRange } }

export function inspectTreeSteps(path: string, source: string, useCase: boolean, tree: Root, headings = headingAnchorsFromTree(source, tree)) {
  const steps: UseCaseStep[] = [], lists: RootOrderedList[] = [], markers: StepMarkerRange[] = [], findings: Finding[] = [], items: StepItem[] = [];
  const occupied = new Set(headings);
  const visit = (node: Nodes, ancestors: readonly Nodes[]): void => {
    if (node.type === 'paragraph') {
      const last = node.children.at(-1);
      if (last?.type !== 'text' || last.position === undefined) return;
      const tags: string[] = [];
      for (const child of node.children) if (child.type === 'html') {
        const tag = /^<(\/?)([a-z][a-z0-9-]*)\b/iu.exec(child.value);
        if (tag === null || /\/\s*>$/u.test(child.value)) continue;
        const name = tag[2]!.toLowerCase();
        if (tag[1] === '/') { const at = tags.lastIndexOf(name); if (at >= 0) tags.splice(at); }
        else if (!['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'].includes(name)) tags.push(name);
      }
      if (tags.length) return;
      const end = last.position.end.offset!;
      const raw = source.slice(last.position.start.offset, end);
      const match = /([ \t]*)\{#([^{}\s]+)\}$/u.exec(raw);
      if (match === null) return;
      const parent = ancestors.at(-1), list = ancestors.at(-2);
      const rootList = useCase && parent?.type === 'listItem' && list?.type === 'list' && list.ordered && ancestors.at(-3)?.type === 'root' && parent.children[0] === node;
      if (match[1] === '') {
        // Only the position of a real step makes the missing space unambiguous.
        if (rootList && DOCUMENT_NAME_PATTERN.test(match[2]!)) findings.push({ code: 'StepMarkerNeedsSpace', path, line: last.position.end.line, message: `Add a space before {#${match[2]!}} to declare this step` });
        return;
      }
      if (!rootList || !DOCUMENT_NAME_PATTERN.test(match[2]!)) {
        findings.push({ code: 'InvalidStepPosition', path, line: last.position.end.line, message: 'Step markers require a valid document name at the end of the first paragraph of a root ordered Use Case item' });
        return;
      }
      const id = match[2]!;
      const lineStart = source.lastIndexOf('\n', end - 1) + 1;
      const range = { line: last.position.end.line, startColumn: end - lineStart - match[0].length, endColumn: end - lineStart };
      markers.push(range);
      const entry = items.find(entry => entry.paragraph === node)!;
      items[items.indexOf(entry)] = { ...entry, marker: { id, start: end - match[0].length, end, range } };
      if (occupied.has(id)) findings.push({ code: 'DuplicateAnchor', path, line: range.line, message: `Step anchor ${id} conflicts with another step or heading anchor` });
      occupied.add(id);
      steps.push({ id, ordinal: steps.length + 1, line: parent.position!.start.line, endLine: parent.position!.end.line, listOrdinal: entry.listOrdinal });
    } else if ('children' in node) {
      if (node.type === 'list' && node.ordered && ancestors.at(-1)?.type === 'root' && useCase) {
        const ordinal = lists.length + 1;
        lists.push({ ordinal, line: node.position!.start.line, endLine: node.position!.end.line, items: node.children.length, marked: 0 });
        for (const item of node.children) if (item.children[0]?.type === 'paragraph') items.push({ item, paragraph: item.children[0], listOrdinal: ordinal });
      }
      node.children.forEach(child => visit(child, [...ancestors, node]));
    }
  };
  visit(tree, []);
  return { steps, lists: lists.map(list => ({ ...list, marked: steps.filter(step => step.listOrdinal === list.ordinal).length })), markers, findings, items };
}
