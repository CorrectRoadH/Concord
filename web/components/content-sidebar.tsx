import { ArrowLeft, ChevronRight, Folder, List } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useIsMobile } from '../hooks/use-mobile.ts';
import { Input } from './ui/input.tsx';
import { Button } from './ui/button.tsx';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from './ui/sheet.tsx';
import { PathContextMenu } from './path-context-menu.tsx';

interface SidebarItemContent {
  readonly id: string;
  readonly path?: string;
  readonly title: string;
  readonly active?: boolean;
  readonly icon?: ReactNode;
  readonly searchText?: string;
  readonly ariaLabel?: string;
  readonly suffix?: ReactNode;
}
export type ContentSidebarItem = SidebarItemContent & ({ readonly href: string; readonly onSelect?: never } | { readonly onSelect: () => void; readonly href?: never });

type SidebarSlot = ReactNode | ((close: () => void) => ReactNode);

export interface ContentSidebarGroup {
  readonly id: string;
  readonly label: string;
  readonly heading?: string;
  readonly items: readonly ContentSidebarItem[];
  readonly emptyMessage?: string;
  readonly filterEmptyMessage?: string;
  readonly treeRoot?: string;
  readonly filterable?: boolean;
  readonly actions?: SidebarSlot;
  readonly footer?: SidebarSlot;
  readonly content?: SidebarSlot;
}
export interface ContentSidebarModel {
  readonly label: string;
  readonly title: string;
  readonly back?: { readonly title: string; readonly href: string };
  readonly groups: readonly ContentSidebarGroup[];
  readonly filter?: { readonly label: string; readonly placeholder: string; readonly value?: string; readonly onChange?: (value: string) => void };
}

export function SidebarItem({ item, label = item.title, tooltip = item.title, onNavigate }: { item: ContentSidebarItem; label?: string; tooltip?: string; onNavigate(): void }) {
  const content = <>{item.icon}<span>{label}</span>{item.suffix}</>;
  const element = item.onSelect
    ? <button className="document-navigation__item" type="button" aria-label={item.ariaLabel} title={tooltip} aria-current={item.active ? 'page' : undefined} onClick={() => { item.onSelect(); onNavigate(); }}>{content}</button>
    : <Link className="document-navigation__item" to={item.href} aria-label={item.ariaLabel} title={tooltip} aria-current={item.active ? 'page' : undefined} onClick={onNavigate}>{content}</Link>;
  return item.path ? <PathContextMenu path={item.path}>{element}</PathContextMenu> : element;
}

interface Directory {
  readonly path: string;
  readonly name: string;
  readonly directories: Map<string, Directory>;
  readonly files: ContentSidebarItem[];
}

function DirectoryLinks({ items, root, query, onNavigate }: { items: readonly ContentSidebarItem[]; root: string; query: string; onNavigate(): void }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const active = items.find(item => item.active)?.id;
  useEffect(() => {
    if (!active) return;
    const parts = active.slice(root.length).split('/');
    setExpanded(previous => {
      const next = { ...previous };
      for (let length = 1; length < parts.length; length++) next[root + parts.slice(0, length).join('/')] = true;
      return next;
    });
  }, [active, root]);
  const tree: Directory = { path: root, name: '', directories: new Map(), files: [] };
  for (const item of items) {
    const parts = item.id.slice(root.length).split('/');
    let directory = tree;
    for (const name of parts.slice(0, -1)) {
      const path = `${directory.path.replace(/\/$/u, '')}/${name}`;
      let child = directory.directories.get(name);
      if (!child) { child = { path, name, directories: new Map(), files: [] }; directory.directories.set(name, child); }
      directory = child;
    }
    directory.files.push(item);
  }
  const render = (directory: Directory): ReactNode => <>
    {[...directory.directories.values()].sort((a, b) => a.name.localeCompare(b.name)).map(child => {
      const open = Boolean(query.trim()) || (expanded[child.path] ?? Boolean(active?.startsWith(`${child.path}/`)));
      return <li key={child.path} className="document-navigation__tree-item"><PathContextMenu path={child.path}><button type="button" className="document-navigation__folder" aria-expanded={open} title={child.path} onClick={() => setExpanded(previous => ({ ...previous, [child.path]: !open }))}><ChevronRight size={14} className={open ? 'rotate-90' : undefined} /><Folder size={14} /><span>{child.name}</span></button></PathContextMenu>
        {open && <ul className="document-navigation__branch">{render(child)}</ul>}
      </li>;
    })}
    {[...directory.files].sort((a, b) => a.id.split('/').at(-1)!.localeCompare(b.id.split('/').at(-1)!)).map(item => <li key={item.id} className="document-navigation__tree-item"><SidebarItem item={item} label={item.id.split('/').at(-1)} tooltip={item.id} onNavigate={onNavigate} /></li>)}
  </>;
  return render(tree);
}

/** Pages own the navigation model; this component owns layout and mobile presentation. */
export function ContentSidebar({ model, actions }: { model: ContentSidebarModel; actions?: ReactNode }) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const initialWidth = model.label === 'Git 变更' ? 280 : 250;
  const [width, setWidth] = useState(initialWidth);
  const resize = (next: number) => setWidth(Math.max(240, Math.min(300, Math.round(next))));
  const [localQuery, setLocalQuery] = useState('');
  const query = model.filter?.value ?? localQuery;
  const setQuery = model.filter?.onChange ?? setLocalQuery;
  const slot = (value: SidebarSlot) => typeof value === 'function' ? value(() => setOpen(false)) : value;
  const content = <nav aria-label="内容导航" className="document-navigation__content">
    <div className="document-navigation__header">
      {model.back && <Link className="document-navigation__back" to={model.back.href} onClick={() => setOpen(false)}><ArrowLeft size={16} />{model.back.title}</Link>}
      <strong>{model.title}</strong>
      {!isMobile && actions}
    </div>
    {model.filter && <Input className="mb-3" aria-label={model.filter.label} placeholder={model.filter.placeholder} value={query} onChange={event => setQuery(event.target.value)} />}
    {model.groups.map((group, index) => {
      const items = group.items.filter(item => !model.filter || group.filterable === false || `${item.title} ${item.id} ${item.path ?? ''} ${item.searchText ?? ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
      return <section key={group.id} className={index ? 'document-navigation__section' : undefined}>
      {group.heading && <h2>{group.heading}</h2>}
      {slot(group.actions)}
      {group.content ? slot(group.content) : <ul aria-label={group.label}>{group.treeRoot ? <DirectoryLinks items={items} root={group.treeRoot} query={query} onNavigate={() => setOpen(false)} /> : items.map(item => <li key={item.id}>
        <SidebarItem item={item} onNavigate={() => setOpen(false)} />
      </li>)}</ul>}
      {!group.content && items.length === 0 && <p className="muted">{query && group.filterable !== false ? group.filterEmptyMessage ?? "没有匹配项" : group.emptyMessage}</p>}
      {slot(group.footer)}
    </section>; })}
  </nav>;
  return isMobile ? <div className="document-navigation-mobile"><Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild><Button variant="outline"><List />内容导航</Button></SheetTrigger>
    <SheetContent side="left" className="document-navigation-sheet" aria-describedby={undefined}><SheetHeader><SheetTitle>{model.label} 导航</SheetTitle></SheetHeader>{content}</SheetContent>
  </Sheet>{actions}</div> : <aside className="document-navigation" aria-label={`${model.label} 侧栏`} style={{ flexBasis: width }}>
    {content}
    <div className="navigation-resizer" role="separator" tabIndex={0} aria-label="调整内容导航宽度" aria-orientation="vertical"
      aria-valuemin={240} aria-valuemax={300} aria-valuenow={width} aria-valuetext={`${width} 像素`}
      onPointerDown={event => { if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={event => {
        const handle = event.currentTarget;
        if (handle.hasPointerCapture(event.pointerId) && handle.parentElement) resize(event.clientX - handle.parentElement.getBoundingClientRect().left);
      }}
      onDoubleClick={() => setWidth(initialWidth)}
      onKeyDown={event => {
        if (event.key === 'ArrowLeft') resize(width - 10);
        else if (event.key === 'ArrowRight') resize(width + 10);
        else if (event.key === 'Home') resize(240);
        else if (event.key === 'End') resize(300);
        else return;
        event.preventDefault();
      }}
    />
  </aside>;
}
