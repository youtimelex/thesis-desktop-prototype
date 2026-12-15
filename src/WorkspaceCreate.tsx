import { InvitationDraftPicker } from './WorkspaceInvitations.tsx';
import type { WorkspaceInvitationDraft } from './types.ts';
import { FieldGroup, Input } from '@vini-ds/ui';
import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { validateWorkspace, validateInvitationDrafts } from './model.ts';
import { useNav } from './navigation.tsx';
import { useStore } from './store.tsx';
import { Button, Field, Modal } from './ui.tsx';

type WorkspaceCreateProps = {
  renderTrigger?: (controls: { disabled: boolean; open: boolean; onOpen: () => void; triggerRef: RefObject<HTMLButtonElement> }) => ReactNode;
  onCreated?: () => void;
};

export function WorkspaceCreate({ renderTrigger, onCreated }: WorkspaceCreateProps) {
  const formId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { state, dispatch, notify } = useStore(); const { go } = useNav();
  const [open, setOpen] = useState(false); const [name, setName] = useState(''); const [error, setError] = useState('');
  const [invitations,setInvitations]=useState<WorkspaceInvitationDraft[]>([]);
  const disabled = !state.server || state.settings.network === 'offline';
  const begin = () => { setInvitations([]); setName(''); setError(''); setOpen(true); };
  const create = () => {
    const validation = validateWorkspace(state, name) ?? validateInvitationDrafts(invitations);
    if (validation || !state.server) { setError(validation ?? 'Сервер недоступен.'); return; }
    const id = crypto.randomUUID();
    dispatch({ type: 'create-workspace', id, name, server: state.server.address, invitationDrafts:invitations });
    setOpen(false); onCreated?.(); go({ page: 'library', scope: { kind: 'area', areaId: id } }); notify('Пространство создано');
  };
  return <>
    {renderTrigger ? renderTrigger({ disabled, open, onOpen: begin, triggerRef }) : <Button ref={triggerRef} icon="plus" disabled={disabled} onClick={begin}>Создать пространство</Button>}
    <Modal className="workspace-create-modal" open={open} onClose={() => setOpen(false)} finalFocus={triggerRef} title="Новое пространство" description="Демонстрационное пространство для записей и папок." footer={<div className="modal-actions"><Button variant="ghost" onClick={() => setOpen(false)}>Отмена</Button><Button type="submit" form={formId} variant="primary" disabled={disabled || !name.trim()}>Создать пространство</Button></div>}>
      <form id={formId} onSubmit={event => { event.preventDefault(); create(); }}>
        <FieldGroup>
        <Field label="Название пространства" error={error}><Input data-vini-input="true" autoFocus aria-label="Название пространства" maxLength={80} placeholder="Например, проектная команда" value={name} onChange={event => { setName(event.target.value); setError(''); }} /></Field>
        <InvitationDraftPicker value={invitations} onChange={setInvitations}/>
        </FieldGroup>
      </form>
    </Modal>
  </>;
}
