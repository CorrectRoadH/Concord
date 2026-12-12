import {
  Activity, ChevronRight, Maximize, Minimize, BookOpen, BookA, Boxes, Brain, ClipboardCheck, Code2, FlaskConical,
  GitBranch, Home, Layers3, Map as MapIcon, Menu, MessageSquareText, PanelTop, Search, Settings, Shapes, SpellCheck, X,
} from 'lucide-react';
import * as stylex from '@stylexjs/stylex';
import { documentHref } from './lib/document-routing.ts';
import { completeDraftNavigation, type ReadBlockers } from './lib/draft-navigation.ts';
import { WorkspaceHealthNotice } from './components/workspace-health-notice.tsx';
import { ProjectionStatus } from './components/projection-status.tsx';
import { Suspense, lazy, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigationScroll } from './hooks/use-navigation-scroll.ts';
import { Link, Navigate, Route, Routes, useBlocker, useLocation, useNavigate } from 'react-router-dom';
import { CloseMobileOnNavigate, DocumentNavigation } from './components/document-navigation.tsx';
import type { WorkspaceProjection } from '../src/model/index.ts';
import { copyText } from './lib/clipboard.ts';
import { Schema } from 'effect';
const DocumentsListPage = lazy(() => import('./pages/documents.tsx').then(module => ({ default: module.DocumentsListPage })));
const FeatureDetailPage = lazy(() => import('./pages/documents.tsx').then(module => ({ default: module.FeatureDetailPage })));
const DocumentDetailPage = lazy(() => import('./pages/documents.tsx').then(module => ({ default: module.DocumentDetailPage })));
const UseCaseDrawer = lazy(() => import('./pages/documents.tsx').then(module => ({ default: module.UseCaseDrawer })));
const ProjectDocsPage = lazy(() => import('./pages/project-docs.tsx').then(module => ({ default: module.ProjectDocsPage })));
const OverviewPage = lazy(() => import('./pages/operations.tsx').then(module => ({ default: module.OverviewPage })));
const ToolsPage = lazy(() => import('./pages/operations.tsx').then(module => ({ default: module.ToolsPage })));
const SettingsPage = lazy(() => import('./pages/settings.tsx').then(module => ({ default: module.SettingsPage })));
const GitPage = lazy(() => import('./pages/git.tsx').then(module => ({ default: module.GitPage })));
const FeedbackDetailPage = lazy(() => import('./pages/feedback.tsx').then(module => ({ default: module.FeedbackDetailPage })));
const FeedbackNavigation = lazy(() => import('./pages/feedback.tsx').then(module => ({ default: module.FeedbackNavigation })));
const FeedbackPage = lazy(() => import('./pages/feedback.tsx').then(module => ({ default: module.FeedbackPage })));
const WritingPage = lazy(() => import('./pages/writing.tsx').then(module => ({ default: module.WritingPage })));
import { ApiError, ConcordApi } from './lib/api.ts';
import { projectDocHref, projectDocPages, projectDocTitle } from './lib/project-docs.ts';
import { humanKind } from './lib/utils.ts';
import { projectionIsConclusive, WorkspaceProvider, useWorkspace } from './workspace.tsx';
import { ThemeToggle } from './theme.tsx';
import { Badge } from './components/ui/badge.tsx';
import { Button } from './components/ui/button.tsx';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog.tsx';
import { Input } from './components/ui/input.tsx';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader,
  SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem,
  SidebarProvider, SidebarRail, SidebarTrigger,
} from './components/ui/sidebar.tsx';

const navigationGroups = [
  { label: '工作区', items: [
    { href: '/git', label: 'Git 变更', icon: GitBranch },
    { href: '/overview', label: '总览', icon: Home },
    { href: '/docs', label: '文档', icon: BookOpen },
    { href: '/memory', label: 'Memory', icon: Brain },
    { href: '/feedback', label: '反馈', icon: MessageSquareText },
  ] },
  { label: '项目规范', items: [
    { href: '/features', label: 'Feature', icon: Shapes },
    { href: '/engineering', label: 'Engineering', icon: Boxes },
    { href: '/roadmap', label: 'Roadmap', icon: MapIcon },
    { href: '/design', label: 'Design', icon: Layers3 },
    { href: '/writing', label: '写作', icon: SpellCheck },
    { href: '/terms', label: '术语', icon: BookA },
  ] },
];

const shellStyles = stylex.create({
  page: {
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    scrollbarWidth: 'none',
  },
});

type SearchScope = '全部' | '测试声明' | '实现声明';

// @concord-code
// @concord-implements docs/feature/web-workbench/README.md
function SearchDialog({ open, scope, onOpenChange }: { open: boolean; scope: SearchScope; onOpenChange(value: boolean): void }) {
  const { snapshot, projection } = useWorkspace(); const conclusive = projectionIsConclusive(projection); const navigate = useNavigate(); const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(30);
  const results = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(); if (!open || (!q && scope === '全部')) return [];
    const pageOwners = new Map(snapshot.pages.map(page => [page.path, page.documentPath]));
    const owners = new Map(snapshot.documents.map(doc => [doc.path, doc]));
    const contractHref = (reference: string, tab: string) => {
      const [path = ''] = reference.split('#');
      const owner = owners.get(pageOwners.get(path) ?? path);
      return owner ? `${documentHref(owner, snapshot.documents)}?tab=${tab}` : '/features';
    };
    const cases = scope === '实现声明' ? [] : snapshot.cases.filter(item => `${item.id} ${item.name} ${item.file} ${item.contract}`.toLocaleLowerCase().includes(q)).map(item => ({ key: `case:${item.id}`, title: item.name, detail: `测试 · ${item.file}:${item.line}`, href: contractHref(item.contract, 'testing') }));
    if (scope === '测试声明') return cases;
    const codes = snapshot.codes.filter(item => `${item.id} ${item.file} ${item.symbol ?? ''} ${item.contracts.join(' ')}`.toLocaleLowerCase().includes(q)).map(item => ({ key: `code:${item.id}`, title: item.symbol ?? `${item.file}:${item.line}`, detail: `实现 · ${item.file}:${item.line}`, href: contractHref(item.contracts[0] ?? '', 'implementation') }));
    if (scope === '实现声明') return codes;
    const documents = snapshot.documents.filter(doc => `${doc.metadata.title} ${doc.metadata.id} ${doc.path}`.toLocaleLowerCase().includes(q)).map(doc => ({ key: doc.path, title: doc.metadata.title, detail: `${humanKind(doc.metadata.kind)} · ${doc.path}`, href: documentHref(doc, snapshot.documents) }));
    const projectDocs = projectDocPages(snapshot).filter(page => `${projectDocTitle(page)} ${page.path}`.toLocaleLowerCase().includes(q)).map(page => ({ key: page.path, title: projectDocTitle(page), detail: `文档 · ${page.path}`, href: projectDocHref(page.path) }));
    const feedback = snapshot.feedback.filter(item => {
      const source = item.document.metadata.kind === 'issue' ? item.document.metadata.source : undefined;
      return [item.document.metadata.title, item.document.metadata.id, item.document.path, source?.title, source?.url, item.remote?.title, item.remote?.url]
        .filter(Boolean).join(' ').toLocaleLowerCase().includes(q);
    }).map(item => ({ key: item.document.path, title: item.document.metadata.title, detail: `反馈 · ${item.document.path}`, href: documentHref(item.document, snapshot.documents) }));
    return [...projectDocs, ...documents, ...feedback, ...cases, ...codes];
  }, [open, query, scope, snapshot]);
  const go = (href: string) => { onOpenChange(false); setQuery(''); navigate(href); };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="search-dialog">
      <DialogHeader>
        <DialogTitle>{scope === '全部' ? '全局搜索' : scope}</DialogTitle>
        <DialogDescription>{scope === '全部' ? '搜索项目文档、Spec、Feature 内的 Use Case、测试与实现声明。' : `共 ${results.length} 条，选择声明查看关联合约。`}</DialogDescription>
      </DialogHeader>
      <div className="search-box">
        <Search size={18} />
        <Input aria-label="搜索工作区" autoFocus value={query} onChange={event => { setQuery(event.target.value); setLimit(30); }} placeholder="名称、ID 或路径…" />
      </div>
      <div className="search-results" key={query}>
        {(query || scope !== '全部') && results.length === 0 && <p className="muted">{conclusive ? '没有匹配内容。' : '当前结果未显示匹配项；投影可能不完整。'}</p>}
        {results.slice(0, limit).map(item => <button key={item.key} onClick={() => go(item.href)}><strong>{item.title}</strong><span>{item.detail}</span></button>)}
        {results.length > limit && <button onClick={() => setLimit(limit + 30)}>显示更多（还有 {results.length - limit} 条）</button>}
      </div>
    </DialogContent>
  </Dialog>;
}

// @concord-code
// @concord-implements docs/feature/web-workbench/architecture.md#web-组件组合
function Shell({ initializationRequest, readBlockers }: { initializationRequest: string | null; readBlockers: ReadBlockers }) {
  useNavigationScroll();
  const { snapshot, git, dirty, notices, clearNotice, flushAutoSave, discardAutoSave } = useWorkspace();
  const location = useLocation(); const [searchScope, setSearchScope] = useState<SearchScope | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const trail = useMemo(() => breadcrumb(location.pathname, location.search, snapshot), [location.pathname, location.search, snapshot]);
  const focused = trail.readable && focusKey === location.key;
  useEffect(() => { setFocusKey(null); }, [location.key]);
  useEffect(() => {
    if (!focused) return;
    const exit = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[role="dialog"], [role="menu"]')) setFocusKey(null);
    };
    window.addEventListener('keydown', exit);
    return () => window.removeEventListener('keydown', exit);
  }, [focused]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !([currentLocation.pathname, nextLocation.pathname].every(path => path === '/writing' || path === '/terms')));
  const [saveBlocked, setSaveBlocked] = useState(false);
  useEffect(() => {
    if (blocker.state !== 'blocked') { setSaveBlocked(false); return; }
    let cancelled = false;
    setSaveBlocked(false);
    void completeDraftNavigation(() => cancelled ? [] : readBlockers(), blocker, flushAutoSave, () => setSaveBlocked(true));
    return () => { cancelled = true; };
  }, [blocker, flushAutoSave, readBlockers]);
  const discardAndLeave = () => {
    if (blocker.state !== 'blocked') return;
    void completeDraftNavigation(readBlockers, blocker, async () => {
      await discardAutoSave();
      return true;
    });
  };
  useEffect(() => { const handler = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); }; window.addEventListener('beforeunload', handler); return () => window.removeEventListener('beforeunload', handler); }, [dirty]);
  useEffect(() => { const handler = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchScope('全部'); } }; window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler); }, []);
  const gitCount = git?.entries.length ?? 0;
  const project = snapshot.root.split('/').filter(Boolean).at(-1) ?? '项目工作区';
  return <SidebarProvider data-focused={focused}>
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="sidebar-brand" title={project}>
          <div className="brand-mark brand-mark--small" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round">
              <path d="M19 6.5 12 2.5 4 7v10l8 4.5 7-4" />
              <path d="m18.5 11-6.5-3.7-4 2.3v4.8l4 2.3 6.5-3.7" />
            </svg>
          </div>
          <div><strong>Concord</strong><span>{project}</span></div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {navigationGroups.map(group => <SidebarGroup key={group.label}>
          <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
          <SidebarMenu>{group.items.map(({ href, label, icon: Icon }) => {
            const active = location.pathname === href || location.pathname.startsWith(`${href}/`);
            return <SidebarMenuItem key={href}>
              <SidebarMenuButton asChild isActive={active} tooltip={label}>
                <CloseMobileOnNavigate href={href} aria-current={active ? 'page' : undefined}><Icon /><span>{label}</span></CloseMobileOnNavigate>
              </SidebarMenuButton>
              {href === '/git' && gitCount > 0 && <SidebarMenuBadge>{gitCount}</SidebarMenuBadge>}
            </SidebarMenuItem>;
          })}</SidebarMenu>
        </SidebarGroup>)}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem><SidebarMenuButton asChild isActive={location.pathname.startsWith('/tools')} tooltip="诊断与工具"><CloseMobileOnNavigate href="/tools"><PanelTop /><span>诊断与工具</span></CloseMobileOnNavigate></SidebarMenuButton></SidebarMenuItem>
          <SidebarMenuItem><SidebarMenuButton asChild isActive={location.pathname.startsWith('/settings')} tooltip="项目设置"><CloseMobileOnNavigate href="/settings"><Settings /><span>项目设置</span></CloseMobileOnNavigate></SidebarMenuButton></SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
    <SidebarInset>
      <header className="topbar">
        <SidebarTrigger aria-label="切换主侧栏"><Menu /></SidebarTrigger>
        <nav className="breadcrumb" aria-label="当前位置" title={trail.path}>
          {trail.parents.map(parent => <Link key={parent.href} to={parent.href}>{parent.label}<ChevronRight size={14} /></Link>)}
          <span aria-current="page">{trail.title}</span>
        </nav>
        {trail.readable && <Button variant="ghost" size="icon" aria-pressed={focused} aria-label="专注模式" title={focused ? '退出专注模式 (Esc)' : '专注模式'} onClick={() => setFocusKey(focused ? null : location.key)}>
          {focused ? <Minimize /> : <Maximize />}
        </Button>}
        <Button variant="outline" className="search-trigger" aria-label="搜索工作区" onClick={() => setSearchScope('全部')}>
          <Search /><span>搜索工作区</span><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
        </Button>
        <ProjectionStatus />
        {dirty && <Badge variant="outline" className="dirty-badge">有未保存更改</Badge>}
        <ThemeToggle />
      </header>
      <div className="document-workspace"><DocumentNavigation />{(location.pathname === "/feedback" || location.pathname.startsWith("/feedback/")) && <Suspense fallback={null}><FeedbackNavigation /></Suspense>}<div id="content-navigation" /><div className={`page ${stylex.props(shellStyles.page).className ?? ''}`}><WorkspaceHealthNotice />{location.pathname === '/docs' && initializationRequest && <InitializationRequest text={initializationRequest} />}<Suspense fallback={<p role="status">正在载入页面…</p>}><Routes><Route path="/" element={<Navigate to="/git" replace />} /><Route path="/overview" element={<OverviewPage onSearch={setSearchScope} />} /><Route path="/features" element={<DocumentsListPage kind="feature" />} /><Route path="/features/:id" element={<FeatureDetailPage />}><Route path="use-cases/:useCaseId" element={<UseCaseDrawer />} /></Route><Route path="/engineering" element={<DocumentsListPage kind="engineering" />} /><Route path="/engineering/:id" element={<DocumentDetailPage kind="engineering" />} /><Route path="/roadmap" element={<DocumentsListPage kind="roadmap" />} /><Route path="/roadmap/:id" element={<DocumentDetailPage kind="roadmap" />} /><Route path="/design" element={<DocumentsListPage kind="design" />} /><Route path="/design/:id" element={<DocumentDetailPage kind="design" />} /><Route path="/memory" element={<DocumentsListPage kind="memory" />} /><Route path="/memory/:id" element={<DocumentDetailPage kind="memory" />} /><Route path="/feedback" element={<FeedbackPage />} /><Route path="/feedback/:id" element={<FeedbackDetailPage />} /><Route path="/docs" element={<ProjectDocsPage />} /><Route element={<WritingPage />}><Route path="/writing" /><Route path="/terms" /></Route><Route path="/git" element={<GitPage />} /><Route path="/tools" element={<ToolsPage />} /><Route path="/settings" element={<SettingsPage />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></Suspense></div></div></SidebarInset><SearchDialog key={searchScope} open={searchScope !== null} scope={searchScope ?? '全部'} onOpenChange={open => { if (!open) setSearchScope(null); }} /><div className="notices" aria-live="polite">{notices.map(notice => <button key={notice.id} className={`notice notice--${notice.tone}`} onClick={() => clearNotice(notice.id)}><span>{notice.text}</span><X size={16} /></button>)}</div><Dialog open={blocker.state === 'blocked' && saveBlocked}><DialogContent showCloseButton={false}><DialogHeader><DialogTitle>离开并丢弃未保存内容？</DialogTitle><DialogDescription>{(location.pathname === '/writing' || location.pathname === '/terms') ? '写作规则与术语在点击保存后写入。留在此页可继续编辑或处理冲突。'  : '自动保存未完成或失败。留在此页可处理冲突或重试。'}</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => blocker.reset?.()}>留在此页</Button><Button variant="destructive" onClick={discardAndLeave}>丢弃并离开</Button></DialogFooter></DialogContent></Dialog></SidebarProvider>;
}

// @concord-code
// @concord-implements docs/feature/web-workbench/architecture.md#url-与导航状态
function breadcrumb(pathname: string, search: string, snapshot: ReturnType<typeof useWorkspace>['snapshot']) {
  const params = new URLSearchParams(search);
  const file = params.get('file');
  const parents: { href: string; label: string }[] = [];
  const category = navigationGroups.flatMap(group => group.items).find(item => pathname === item.href || pathname.startsWith(`${item.href}/`));
  const labels = new Map([['/overview', '项目总览'], ['/git', '未提交变更'], ['/tools', '诊断与工具'], ['/settings', '项目设置']]);
  const fallback = { parents, title: labels.get(pathname) ?? category?.label ?? pathname, path: pathname, readable: false };
  if (!category) return fallback;
  if (pathname === '/docs' && file) {
    const page = projectDocPages(snapshot).find(item => item.path === file);
    if (!page) return fallback;
    return { parents: [category], title: projectDocTitle(page), path: file, readable: true };
  }
  if (category.href === pathname) return fallback;
  const [ownerPath = pathname] = pathname.split('/use-cases/');
  const owner = snapshot.documents.find(doc => doc.metadata.kind !== 'use-case' && documentHref(doc, snapshot.documents) === ownerPath);
  if (!owner) return fallback;
  parents.push(category);
  if (ownerPath !== pathname) {
    const child = snapshot.documents.find(doc => doc.metadata.kind === 'use-case' && documentHref(doc, snapshot.documents) === pathname);
    if (child) {
      parents.push({ href: ownerPath, label: owner.metadata.title });
      return { parents, title: child.metadata.title, path: child.path, readable: false };
    }
  }
  const tab = params.get('tab');
  const readable = owner.metadata.kind !== 'issue' && (!tab || tab === 'body' || tab === 'pages');
  return { parents, title: owner.metadata.title, path: file ?? owner.path, readable };
}

/** Keep the workbench mounted while hiding an unreadable or identity-mismatched result. */
// @concord-code
// @concord-implements docs/feature/web-workbench/use-case/use-web-workbench.md#验收
function WorkspaceGate({ children }: { readonly children: ReactNode }) {
  const { workspaceIssue, refreshIssue, requestRefresh, act } = useWorkspace();
  const [working, setWorking] = useState(false);
  const blocking = workspaceIssue !== null;
  const pending = workspaceIssue?.code === 'WorkspaceProjectionPending';
  const recovering = workspaceIssue?.code === 'RecoveryRequired';
  const unavailable = workspaceIssue?.code === 'WorkspaceProjectionUnavailable';
  const cleanupFailed = workspaceIssue?.code === 'CleanupFailed';
  const canRetry = workspaceIssue?.code !== 'CleanupFailed';
  const retry = async () => {
    setWorking(true);
    try {
      if (recovering) await act({ action: 'recover' }, '恢复已执行，正在重新读取工作区。');
      else await requestRefresh();
    } catch { /* The provider keeps and renders the named response. */ }
    finally { setWorking(false); }
  };
  const title = pending ? '正在构建工作区投影…'
    : recovering ? '发布恢复阻断了工作区'
    : unavailable ? '工作区投影不可用'
    : cleanupFailed ? 'View 清理失败，需要重启'
    : '无法读取工作区';
  return <>
    <div hidden={blocking}>{children}</div>
    <main hidden={!blocking} className="startup-page"><section className="startup-card"><div className="brand-mark">C</div><h1>{title}</h1>
      {workspaceIssue && (pending
        ? <p role="status">当前配置身份尚无可读结果；每 2 秒重试一次，不展示上一身份的导航。</p>
        : <><p role="alert">{workspaceIssue.message}</p>{workspaceIssue.hint && <p className="muted">{workspaceIssue.hint}</p>}
          {cleanupFailed && <p className="muted">请重启 View 以便既有租约恢复协议回收现场；不要在当前进程内重试恢复。</p>}
          <p className="muted">错误码：{workspaceIssue.code}</p></>)}
      {refreshIssue && <div className="callout callout--warning"><strong>后台刷新请求失败，写入结果未因此改变</strong><p>{refreshIssue.code}：{refreshIssue.message}</p></div>}
      <Button hidden={!canRetry} disabled={working} variant={recovering ? 'default' : 'outline'} onClick={() => void retry()}>
        {working ? (recovering ? '正在恢复…' : '正在重试…') : recovering ? '恢复中断的发布' : pending || unavailable ? '重试刷新' : '重试'}
      </Button>
    </section></main>
  </>;
}

// @concord-code
// @concord-implements docs/feature/web-workbench/use-case/use-web-workbench.md#验收
function failureDetails(details: unknown): { readonly hint?: string; readonly reason?: string } {
  if (typeof details !== 'object' || details === null) return {};
  const record = details as Record<string, unknown>;
  return {
    ...(typeof record.hint === 'string' && record.hint.length > 0 ? { hint: record.hint } : {}),
    ...(typeof record.reason === 'string' && record.reason.length > 0 ? { reason: record.reason } : {}),
  };
}

// @concord-code
// @concord-implements docs/feature/project-onboarding/use-case/open-uninitialized-repo.md#web
function isUninitialized(data: WorkspaceProjection): boolean {
  const diagnostic = Schema.decodeUnknownExit(Schema.Struct({ findings: Schema.Array(Schema.Struct({
    code: Schema.String,
  })) }), { onExcessProperty: 'ignore' })(data.snapshot.diagnostics);
  return diagnostic._tag === 'Success' && diagnostic.value.findings.some(finding => finding.code === 'ProjectNotInitialized');
}

// @concord-code
// @concord-implements docs/feature/project-onboarding/use-case/open-uninitialized-repo.md#web
function InitializationRequest({ text }: { text: string }) {
  const { notify } = useWorkspace();
  const copy = () => {
    void copyText(text).then(() => notify('已复制给 agent 的请求。', 'success'), () => notify('无法复制，请检查浏览器剪贴板权限。', 'error'));
  };
  return <section className="flex flex-col items-start gap-3">
    <p className="whitespace-pre-wrap break-words">{text}</p>
    <Button variant="outline" onClick={copy}>复制给 agent</Button>
  </section>;
}

// @concord-code
// @concord-implements docs/feature/web-workbench/architecture.md#url-与导航状态
export function App({ readBlockers }: { readBlockers: ReadBlockers }) {
  const navigate = useNavigate();
  const [api] = useState(() => new ConcordApi());
  const [data, setData] = useState<WorkspaceProjection | null>(null);
  const [error, setError] = useState<{ code: string; message: string; hint?: string; reason?: string } | null>(null);
  const [building, setBuilding] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [initializing, setInitializing] = useState(false);
  const [waitingForInitialization, setWaitingForInitialization] = useState(false);
  const [initializationRequest, setInitializationRequest] = useState<string | null>(null);
  const [initializationError, setInitializationError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void api.workspace(controller.signal).then(
      value => { if (!controller.signal.aborted) {
        if (waitingForInitialization && isUninitialized(value)) { setBuilding(true); return; }
        setData(value); setError(null); setBuilding(false); setWaitingForInitialization(false);
      } },
      cause => {
        if (controller.signal.aborted) return;
        const code = cause instanceof ApiError ? cause.code : 'OperationFailed';
        if (code === 'WorkspaceProjectionPending') { setError(null); setBuilding(true); return; }
        setBuilding(false);
        setError({ code, message: cause instanceof Error ? cause.message : String(cause), ...(cause instanceof ApiError ? failureDetails(cause.details) : {}) });
      },
    );
    return () => controller.abort();
  }, [api, attempt, waitingForInitialization]);
  // HawdbBusy is a short read-side lock collision: retry only the cached GET,
  // keeping the unavailable state visible while each request is in flight.
  useEffect(() => {
    if (data || error?.code !== 'WorkspaceProjectionUnavailable' || error.reason !== 'HawdbBusy') return undefined;
    const timer = window.setInterval(() => setAttempt(value => value + 1), 2000);
    return () => window.clearInterval(timer);
  }, [data, error?.code, error?.reason]);
  // The first result has no cache; retry the poll-level read every two seconds.
  useEffect(() => {
    if (!building) return undefined;
    const timer = window.setInterval(() => setAttempt(value => value + 1), 2000);
    return () => window.clearInterval(timer);
  }, [building]);
  const retryRefresh = async () => { await api.requestWorkspaceRefresh().catch(() => undefined); setAttempt(value => value + 1); };
  const initializeProject = async () => {
    setInitializing(true); setInitializationError('');
    try {
      await api.action({ action: 'init' });
      setInitializationRequest(`${data!.snapshot.root} 刚初始化了 Concord。\n请运行 concord --skill start，先问我从零写 Spec 还是为已有代码补写，再按对应的写作指南开始写。`);
      setWaitingForInitialization(true); setData(null); setBuilding(true);
      navigate('/docs');
      await api.requestWorkspaceRefresh();
      setAttempt(value => value + 1);
    } catch (cause) { setInitializationError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setInitializing(false); }
  };
  const recover = () => {
    setRecovering(true);
    void api.action({ action: 'recover' }).then(
      result => {
        if (typeof result === 'object' && result !== null && 'status' in result && result.status === 'blocked') {
          setError({ code: 'CleanupFailed', message: '恢复仍被执行进程清理状态阻塞，现场已保留。发布前须确认进程清理。' });
        } else { setError(null); setAttempt(value => value + 1); }
      },
      cause => setError({ code: cause instanceof ApiError ? cause.code : 'OperationFailed', message: cause instanceof Error ? cause.message : String(cause), ...(cause instanceof ApiError ? failureDetails(cause.details) : {}) }),
    ).finally(() => setRecovering(false));
  };
  if (!data) {
    const needsRecovery = error?.code === 'RecoveryRequired';
    const cleanupFailed = error?.code === 'CleanupFailed';
    const heading = building ? '正在构建工作区投影…'
      : needsRecovery ? '发布被中断阻断'
      : cleanupFailed ? 'View 清理失败，需要重启'
      : error?.code === 'WorkspaceProjectionUnavailable' ? '工作区投影不可用'
      : error ? '无法加载工作台'
      : '正在加载工作台…';
    return <main className="startup-page"><section className="startup-card"><div className="brand-mark">C</div><h1>{heading}</h1>
      {building
        ? <><p role="status">首次构建可能需要最多 60 秒；工作台每 2 秒自动重试，不执行同步来源扫描。</p><Button variant="outline" onClick={() => void retryRefresh()}>立即重试</Button></>
        : error
          ? <><p role="alert">{error.message}</p>{error.hint && <p className="muted">{error.hint}</p>}<p className="muted">错误码：{error.code}{error.reason ? ` · 原因：${error.reason}` : ''}</p>
            {cleanupFailed && <p className="muted">请重启 View 以便既有租约恢复协议回收现场；不要在当前进程内重试恢复。</p>}
            {needsRecovery && <Button disabled={recovering} onClick={recover}>{recovering ? '正在恢复…' : '恢复中断的发布'}</Button>}
            {!cleanupFailed && <Button disabled={recovering} variant="outline" onClick={() => void retryRefresh()}>重试</Button>}
          </>
          : <p role="status">正在读取项目工作区。</p>}
    </section></main>;
  }
  if (isUninitialized(data)) return <main className="startup-page"><section className="startup-card"><div className="brand-mark">C</div>
    <h1>这个仓库还没有初始化 Concord</h1>
    <Button disabled={initializing} onClick={() => void initializeProject()}>{initializing ? '正在初始化…' : '初始化 Concord'}</Button>
    {initializationError && <p role="alert">{initializationError}</p>}
  </section></main>;
  return <WorkspaceProvider initial={data} api={api}><WorkspaceGate><Shell initializationRequest={initializationRequest} readBlockers={readBlockers} /></WorkspaceGate></WorkspaceProvider>;
}
