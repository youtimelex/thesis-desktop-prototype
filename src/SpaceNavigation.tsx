import { WorkspacePinMenuItem } from './WorkspacePinMenuItem.tsx';
import { WorkspaceCreate } from './WorkspaceCreate.tsx';
import { WorkspaceRenameDialog, WorkspaceRenameMenuItem } from './WorkspaceRename.tsx';
import {useEffect,useRef,useState} from 'react';
import { SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuItem, SidebarMenuButton, SidebarMenuAction, SidebarMenuBadge, DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, useSidebar, TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from '@vini-ds/ui';
import { areaRecordCount, isWorkspacePinned, canManageInvitationDrafts, pluralRecords, workspaceList } from './model.ts';
import { useStore } from './store.tsx';
import { useNav } from './navigation.tsx';
import { Icon, MenuItem } from './ui.tsx';

function restoreSpaceMenuFocus(closeType: string, action?: HTMLElement | null) {
 if (closeType !== 'mouse' && closeType !== 'touch' && closeType !== 'pen') return true;
 // Let the menu finish closing before clearing the row's pointer focus.
 queueMicrotask(() => action?.blur());
 return false;
}

// VINi Atlas Default / Projects pattern. Product supplies destinations and content.
export function SpaceNavigation({ activeArea }: { activeArea?: string | null }) {
 const {state}=useStore(); const {openList,go,route}=useNav(); const {isMobile,setOpenMobile}=useSidebar();
 const [renameId,setRenameId]=useState<string|null>(null);
 const renameTrigger=useRef<HTMLElement | null>(null);
 const menuActions=useRef(new Map<string,HTMLElement>());
 const [hover,setHover]=useState(()=>window.matchMedia('(hover:hover) and (pointer:fine)').matches);
 useEffect(()=>{const q=window.matchMedia('(hover:hover) and (pointer:fine)');const sync=()=>setHover(q.matches);q.addEventListener('change',sync);return()=>q.removeEventListener('change',sync);},[]);
 const navigate=(action:()=>void)=>{action();setOpenMobile(false);};
 const catalogueButton = useRef<HTMLButtonElement>(null);
 const spaces = workspaceList(state);
 const spaceCount = spaces.length + 1; // The catalogue includes «Личное».
 const pinnedSpaces = spaces.filter(space => isWorkspacePinned(state, space.id));
 const catalogueActive = route.page === 'workspaces' || Boolean(activeArea && activeArea !== 'personal' && !pinnedSpaces.some(space => space.id === activeArea));
 const renderSpace = (space: {id: string; name: string; members: {name: string}[]}) => {
  const count=areaRecordCount(state,space.id);
  const folders=state.folders.filter(f=>f.areaId===space.id&&f.server===state.server?.address);
  return <SidebarMenuItem key={space.id} className="space-nav-item" data-action-hover={hover ? 'true' : 'false'}>
   <Tooltip><TooltipTrigger render={<SidebarMenuButton className="atlas-project-link" isActive={activeArea===space.id} aria-current={activeArea===space.id?'page':undefined} aria-label={`Пространство: ${space.name}`} aria-description={pluralRecords(count)} onClick={()=>navigate(()=>openList({kind:'area',areaId:space.id}))}>
    <Icon name={space.id==='personal'?'user':'sensorDoor'} size={16}/><span>{space.name}</span>
   </SidebarMenuButton>}/><TooltipContent>{space.name} · {pluralRecords(count)}</TooltipContent></Tooltip>
   <SidebarMenuBadge className="space-nav-count" aria-hidden="true">{count}</SidebarMenuBadge>
   <DropdownMenu><DropdownMenuTrigger render={<SidebarMenuAction ref={element=>{if(element)menuActions.current.set(space.id,element);else menuActions.current.delete(space.id);}} showOnHover={hover} aria-label={`Действия пространства: ${space.name}`} />}><Icon name="more" size={16}/></DropdownMenuTrigger>
    <DropdownMenuContent side={isMobile?'bottom':'right'} align={isMobile?'end':'start'} className="atlas-project-menu" finalFocus={closeType => restoreSpaceMenuFocus(closeType, menuActions.current.get(space.id))}>
     <WorkspacePinMenuItem workspaceId={space.id} onChange={() => requestAnimationFrame(() => catalogueButton.current?.focus())}/>
     <WorkspaceRenameMenuItem workspaceId={space.id} onRename={id=>{renameTrigger.current=menuActions.current.get(id)??null;setRenameId(id);}}/>
     <MenuItem icon="folder" onSelect={()=>navigate(()=>go({page:'folders',areaId:space.id}))}>Управление папками</MenuItem>
     {(space.members.length>0 || canManageInvitationDrafts(state,space.id))&&<MenuItem icon="users" onSelect={()=>navigate(()=>go({page:'members',areaId:space.id}))}>Участники</MenuItem>}
     {[{id:'root',name:space.id==='personal'?'Без папки':'В корне пространства'},...folders].map(folder=><MenuItem key={folder.id} icon={folder.id==='root'?'file':'folder'} onSelect={()=>navigate(()=>openList({kind:'folder',areaId:space.id,folderId:folder.id}))}>{folder.name}</MenuItem>)}
    </DropdownMenuContent>
   </DropdownMenu>
  </SidebarMenuItem>;
 };
 return <><TooltipProvider><nav aria-label="Пространства">
  <SidebarGroup><SidebarGroupLabel>Пространства</SidebarGroupLabel><SidebarMenu>
   {renderSpace({id:'personal',name:'Личное',members:[]})}
   <SidebarMenuItem className="space-nav-item" data-action-hover={hover ? 'true' : 'false'}>
   <SidebarMenuButton ref={catalogueButton} className="atlas-project-link" isActive={catalogueActive}
    aria-current={route.page === 'workspaces' ? 'page' : catalogueActive ? 'location' : undefined}
    aria-label="Все пространства" aria-description={`Всего пространств: ${spaceCount}`} onClick={()=>navigate(()=>go({page:'workspaces'}))}>
    <Icon name="listAlt" size={16}/><span>Все пространства</span>
   </SidebarMenuButton>
   <SidebarMenuBadge className="space-nav-count" aria-hidden="true">{spaceCount}</SidebarMenuBadge>
   <WorkspaceCreate onCreated={() => setOpenMobile(false)} renderTrigger={({ disabled, open, onOpen, triggerRef }) => (
    <DropdownMenu>
     <DropdownMenuTrigger render={<SidebarMenuAction ref={triggerRef} showOnHover={hover} aria-label="Действия со всеми пространствами" />}><Icon name="more" size={16}/></DropdownMenuTrigger>
     <DropdownMenuContent side={isMobile?'bottom':'right'} align={isMobile?'end':'start'} className="atlas-project-menu"
      finalFocus={closeType => !open && restoreSpaceMenuFocus(closeType, triggerRef.current)}>
      <MenuItem icon="plus" disabled={disabled} onSelect={onOpen}>Создать пространство</MenuItem>
     </DropdownMenuContent>
    </DropdownMenu>
   )}/>
   </SidebarMenuItem>
  </SidebarMenu></SidebarGroup>
  {pinnedSpaces.length > 0 && <SidebarGroup><SidebarGroupLabel>Закреплённые</SidebarGroupLabel>
   <SidebarMenu>{pinnedSpaces.map(renderSpace)}</SidebarMenu>
  </SidebarGroup>}
 </nav></TooltipProvider><WorkspaceRenameDialog finalFocus={renameTrigger} workspaceId={renameId} onClose={()=>setRenameId(null)}/></>;
}
