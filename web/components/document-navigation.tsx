import { FileText, Folder } from 'lucide-react';
import { Suspense, lazy } from 'react';
import { projectDocHref, projectDocPages, projectDocTitle } from '../lib/project-docs.ts';
import { documentHref } from '../lib/document-routing.ts';
import { Link, useLocation } from 'react-router-dom';
import { projectionIsConclusive, useWorkspace } from '../workspace.tsx';
import { ContentSidebar, type ContentSidebarGroup } from './content-sidebar.tsx';
import { useSidebar } from './ui/sidebar.tsx';
const CreateDocument = lazy(() => import('../pages/documents.tsx').then(module => ({ default: module.CreateDocument })));

import { documentCategories as sections, documentsInCategory } from '../lib/workspace-display.ts';

export function CloseMobileOnNavigate({ children, href, onClick, ...props }: Omit<React.ComponentProps<typeof Link>, 'to'> & { href: string }) {
  const { setOpenMobile } = useSidebar();
  return <Link {...props} to={href} onClick={event => { onClick?.(event); if (!event.defaultPrevented) setOpenMobile(false); }}>{children}</Link>;
}

export function DocumentNavigation() {
  const { snapshot, projection } = useWorkspace();
  const conclusive = projectionIsConclusive(projection);
  const { pathname, search } = useLocation();
  if (pathname === '/docs') return <ProjectDocNavigation search={search} />;
  const section = sections.find(item => pathname === item.href || pathname.startsWith(`${item.href}/`));
  if (!section) return null;
  const remote = section.kind === 'memory' && snapshot.project?.memory?.provider === 'nmem';
  const documents = documentsInCategory(snapshot, section.kind);
  const selected = documents.find(document => { const href = documentHref(document, snapshot.documents); return pathname === href || pathname.startsWith(`${href}/`); });
  const groups: ContentSidebarGroup[] = [{
    id: 'documents', label: remote ? "历史本地文件" : `${section.label} 列表`, emptyMessage: conclusive ? `暂无 ${section.label}` : `当前结果暂未显示 ${section.label}`,
    filterEmptyMessage: conclusive ? `没有匹配的 ${section.label}` : `当前结果未显示匹配项，列表可能不完整`,
    items: documents.map(document => ({
      id: document.path, path: document.path, href: documentHref(document, snapshot.documents),
      title: document.metadata.title, active: selected?.path === document.path, icon: <FileText size={16} />,
    })),
  }];
  return <ContentSidebar key={section.kind} actions={remote ? <Link to="/memory">搜索 Nowledge Mem</Link> : <Suspense fallback={null}><CreateDocument kind={section.kind} /></Suspense>} model={{ label: section.label, title: section.label,
    filter: { label: `筛选 ${section.label}`, placeholder: '按标题或 ID 筛选…' }, groups }} />;
}

function ProjectDocNavigation({ search }: { readonly search: string }) {
  const { snapshot, projection } = useWorkspace();
  const conclusive = projectionIsConclusive(projection);
  const selected = new URLSearchParams(search).get('file');
  const pages = projectDocPages(snapshot);
  const root = pages.filter(page => !page.path.startsWith('docs/_template/'));
  const templates = pages.filter(page => page.path.startsWith('docs/_template/'));
  const item = (page: typeof pages[number]) => ({
    id: page.path, path: page.path,
    href: projectDocHref(page.path),
    title: projectDocTitle(page),
    active: selected === page.path,
    icon: <FileText size={16} />,
  });
  const groups: ContentSidebarGroup[] = [
    { id: 'project', label: '项目文档', heading: '项目文档', items: root.map(item), emptyMessage: conclusive ? '暂无项目文档' : '当前结果暂未包含全部项目文档', filterEmptyMessage: conclusive ? '没有匹配的项目文档' : '当前结果未显示匹配文档，列表可能不完整' },
    ...(templates.length === 0 ? [] : [{ id: 'templates', label: '参考模板', heading: '参考模板', treeRoot: 'docs/_template/', items: templates.map(item) }]),
  ];
  return <ContentSidebar key="docs" model={{
    label: '文档',
    title: '文档',
    filter: { label: '筛选文档', placeholder: '按标题或路径筛选…' },
    groups,
  }} />;
}
