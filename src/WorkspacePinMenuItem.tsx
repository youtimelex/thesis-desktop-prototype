import { isWorkspacePinned } from './model.ts';
import { useStore } from './store.tsx';
import { MenuItem } from './ui.tsx';

export function WorkspacePinMenuItem({ workspaceId, onChange }: { workspaceId: string; onChange?: () => void }) {
  const { state, dispatch } = useStore();
  if (workspaceId === 'personal' || !state.server || !state.authenticated) return null;
  const server = state.server.address;
  const pinned = isWorkspacePinned(state, workspaceId);
  return <MenuItem icon="pin" onSelect={() => {
    dispatch({ type: 'set-workspace-pinned', id: workspaceId, server, pinned: !pinned });
    onChange?.();
  }}>{pinned ? 'Открепить' : 'Закрепить в боковой панели'}</MenuItem>;
}
