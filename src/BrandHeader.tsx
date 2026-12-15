import { Item, ItemMedia, SidebarHeader, SidebarTrigger, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger, useSidebar } from '@vini-ds/ui';
import { useStore } from './store.tsx';
import { useNav } from './navigation.tsx';
import { Icon } from './ui.tsx';

export function BrandHeader() {
  const { state } = useStore();
  const { isMobile, setOpenMobile } = useSidebar();
  const { go, route } = useNav();
  return <SidebarHeader>
    <div className="atlas-brand-row">
      <TooltipProvider><Tooltip>
        <TooltipTrigger render={
          <Item size="xs" render={<button type="button" />} className="atlas-brand"
            aria-current={route.page === 'home' ? 'page' : undefined}
            onClick={() => { go({ page: 'home' }); setOpenMobile(false); }}>
            <span className="atlas-brand-frame">
              <ItemMedia variant="icon" aria-hidden="true"><Icon name="organization" className="atlas-brand-icon" /></ItemMedia>
            </span>
            <span className="server-copy">
              <strong className="vini-text-desktop-control-medium-500">Vinteo Тезис</strong>
              <small className="vini-text-desktop-caption-regular-300">{state.server?.address ?? 'Укажите адрес'}</small>
              <span className="sr-only">На главную</span>
            </span>
          </Item>
        } />
        <TooltipContent>На главную</TooltipContent>
      </Tooltip></TooltipProvider>
      {isMobile && <SidebarTrigger aria-label="Закрыть навигацию" />}
    </div>
  </SidebarHeader>;
}
