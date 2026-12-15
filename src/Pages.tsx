import { WorkspacePinMenuItem } from './WorkspacePinMenuItem.tsx';
import { workspaceOwnerLabel } from './workspaceOwner.ts';
import { WorkspaceInvitationEditor } from './WorkspaceInvitations.tsx';
import { WorkspaceRenameDialog, WorkspaceRenameMenuItem } from './WorkspaceRename.tsx';
import './space-pages.css';
import { ServerChangeDialog } from './LoginPage.tsx';
import { Item, ItemGroup, ItemMedia, ItemContent, ItemTitle, ItemActions, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@vini-ds/ui';
import { PageHeader, PanelHeader } from './PageHeader.tsx';
import { settingsSections } from './SettingsNavigation.tsx';
import { Alert, AlertDescription, Card, CardContent, FieldError } from '@vini-ds/ui';
import { OWNER } from './fixtures.ts';
import { Input } from '@vini-ds/ui';
import { normalizeBrandHex, useAppearance, type AppearanceColorway } from './appearance.tsx';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { areaName, demoMembers, canManageInvitationDrafts, isOnServer, pluralRecords, validateFolder, visibleDialogs, visibleRecords, workspaceList } from './model.ts';
import { useNav } from './navigation.tsx';
import { useStore } from './store.tsx';
import { Avatar, Badge, Button, Confirm, Empty, Field, Icon, IconButton, Menu, MenuItem, Modal, Select, Toggle } from './ui.tsx';
import { WorkspaceCreate } from './WorkspaceCreate.tsx';
import type { Folder } from './types.ts';

export function WorkspacesPage() {
  const { state } = useStore(); const { go, startDialog } = useNav(); const spaces = workspaceList(state);
  const [renameId, setRenameId] = useState<string | null>(null);
  const factsId = useId();
  const [compactCatalogue, setCompactCatalogue] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)');
    const sync = () => setCompactCatalogue(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const records = visibleRecords(state);
  const areas = [{ id: 'personal', name: 'Личное', description: 'Только вам', personal: true, members: [] }, ...spaces.map(w => ({ ...w, personal: false }))];
  return <div className="spaces-page">
    <PanelHeader><PageHeader title="Пространства" count={areas.length} actions={<WorkspaceCreate />} /></PanelHeader>
    <div className="page-scroll">
      <Table density="compact" className="workspace-catalogue" containerClassName="workspace-catalogue-container" containerLabel="Каталог пространств" aria-label="Пространства">
        <TableHeader><TableRow><TableHead scope="col">Пространство</TableHead><TableHead scope="col" className="workspace-owner-column">Владелец</TableHead><TableHead scope="col" className="workspace-number-column">Записи</TableHead><TableHead scope="col" className="workspace-number-column">Папки</TableHead><TableHead scope="col" className="workspace-action-column"><span className="sr-only">Действия</span></TableHead></TableRow></TableHeader>
        <TableBody>{areas.map(area => {
          const owner = workspaceOwnerLabel(state,area.id);
          const areaRecords = records.filter(r => r.areaId === area.id);
          const folders = state.folders.filter(f => f.areaId === area.id && f.server === state.server?.address).length;
          const descriptionId = `${factsId}-description-${encodeURIComponent(area.id)}`;
          const compactFactsId = `${factsId}-facts-${encodeURIComponent(area.id)}`;
          const descriptionIds = [area.description ? descriptionId : null, compactCatalogue ? compactFactsId : null].filter(Boolean).join(' ') || undefined;
          return <TableRow key={area.id} className="workspace-catalogue-row">
            <TableCell><button className="workspace-catalogue-link" aria-label={`Открыть пространство: ${area.name}`} aria-describedby={descriptionIds} onClick={() => go({ page: 'library', scope: { kind: 'area', areaId: area.id } })}><Icon name={area.personal ? 'user' : 'sensorDoor'} size={20} /><span><strong>{area.name}</strong>{area.description && <small id={descriptionId} className="workspace-catalogue-description">{area.description}</small>}<small id={compactFactsId} className="workspace-catalogue-mobile-facts">{pluralRecords(areaRecords.length)} · Папки: {folders}<br/>Владелец: {owner}</small></span></button></TableCell>
            <TableCell className="workspace-owner-column">{owner}</TableCell><TableCell className="workspace-number-column">{areaRecords.length}</TableCell><TableCell className="workspace-number-column">{folders}</TableCell><TableCell className="workspace-action-column"><div className="workspace-row-actions"><Menu label={`Действия пространства: ${area.name}`} trigger={<IconButton icon="more" label={`Действия пространства: ${area.name}`} />}><WorkspacePinMenuItem workspaceId={area.id}/><MenuItem icon="chat" onSelect={() => startDialog({mode:'auto',areaId:area.id,recordIds:[]})}>Спросить ассистента</MenuItem><MenuItem icon="folder" onSelect={() => go({page:'folders',areaId:area.id})}>Папки</MenuItem>{(area.members.length > 0 || canManageInvitationDrafts(state,area.id)) && <MenuItem icon="users" onSelect={() => go({page:'members',areaId:area.id})}>Участники</MenuItem>}<WorkspaceRenameMenuItem workspaceId={area.id} onRename={setRenameId} /></Menu></div></TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>
    </div>
    <WorkspaceRenameDialog workspaceId={renameId} onClose={() => setRenameId(null)} />
  </div>;
}

export function MembersPage({ areaId }: { areaId: string }) {
  const { state } = useStore(); const workspace = workspaceList(state).find(w => w.id === areaId);
  const members = demoMembers(state,areaId);
  if (!workspace) return <Empty icon="users" title="Пространство недоступно" description="Проверьте подключение к исходному серверу." />;
  return <div className="page-scroll"><div className="page-inner"><PageHeader title="Участники" count={members.length} description="Локальный демосписок. Без изменения доступа и отправки приглашений." actions={<WorkspaceInvitationEditor workspaceId={areaId}/>} /><Table density="default" className="members-table" containerClassName="members-table-container" containerLabel="Участники пространства" aria-label="Участники пространства"><TableHeader><TableRow><TableHead scope="col">Участник</TableHead><TableHead scope="col" className="member-email-column">Электронная почта</TableHead><TableHead scope="col" className="member-role-column">Роль</TableHead></TableRow></TableHeader><TableBody>{members.map(m => <TableRow key={m.email}><TableCell><div className="member-identity"><Avatar name={m.name} size="small" /><span className="member-name">{m.name}{m.email === 'alexey.petrov@sever.ru' && <small>Вы</small>}</span></div></TableCell><TableCell className="member-email-column">{m.email}</TableCell><TableCell className="member-role-column">{m.role}</TableCell></TableRow>)}</TableBody></Table><p className="vini-text-desktop-caption-regular-400 table-explanation"><Icon name="info" size={16} />Участники пространства и распознанные спикеры — разные списки.</p></div></div>;
}

export function FoldersPage({ areaId }: { areaId: string | null }) {
  const { state, dispatch, notify } = useStore(); const { go } = useNav();
  const [editing, setEditing] = useState<Folder | 'new' | null>(null); const [name, setName] = useState(''); const [error, setError] = useState(''); const [deleting, setDeleting] = useState<Folder | null>(null);
  const folders = state.folders.filter(f => f.areaId === areaId && f.server === state.server?.address);
  const offline = state.settings.network === 'offline'; const canCreate = areaId === 'personal' || areaId !== null && workspaceList(state).some(w => w.id === areaId);
  if (areaId && !canCreate) return <Empty icon="folder" title="Пространство недоступно" description="Проверьте подключение к исходному серверу." />;
  const count = (folderId: string | null) => visibleRecords(state).filter(r => r.server === state.server?.address && r.areaId === areaId && r.folderId === folderId && isOnServer(r)).length;
  return <div className="page-scroll folders-page"><div className="page-inner"><PageHeader title={areaId ? 'Папки' : 'Папки без пространства'} count={folders.length} actions={canCreate ? <Button icon="plus" disabled={offline} onClick={() => { setName(''); setError(''); setEditing('new'); }}>Создать папку</Button> : undefined} />
    {offline && <Alert role="note" className="vini-inline-notice"><Icon alert name="offline" size={18}/><AlertDescription>Папки доступны для просмотра. Для изменений подключитесь к сети.</AlertDescription></Alert>}
    <ItemGroup role="list" aria-label="Папки пространства"><div className="compact-folder-row" role="listitem"><Item size="xs" render={<button type="button"/>} className="compact-folder-open" onClick={() => go({ page: 'library', scope: { kind: 'folder', areaId: areaId ?? 'legacy', folderId: 'root' } })}><ItemMedia><Icon name="file" /></ItemMedia><ItemContent><ItemTitle>{areaId && areaId !== 'personal' ? 'В корне пространства' : 'Без папки'}</ItemTitle></ItemContent><ItemActions><span className="compact-folder-count vini-text-desktop-body-regular-500">{pluralRecords(count(null))}</span><Icon name="right" size={16} /></ItemActions></Item></div>{folders.map(folder => <div className="compact-folder-row" role="listitem" key={folder.id}><Item size="xs" render={<button type="button"/>} className="compact-folder-open" aria-label={`Открыть папку: ${folder.name}`} onClick={() => go({ page: 'library', scope: { kind: 'folder', areaId: areaId ?? 'legacy', folderId: folder.id } })}><ItemMedia><Icon name="folder" /></ItemMedia><ItemContent><ItemTitle><TooltipProvider><Tooltip><TooltipTrigger render={<span className="compact-folder-name"/>}>{folder.name}</TooltipTrigger><TooltipContent>{folder.name}</TooltipContent></Tooltip></TooltipProvider></ItemTitle></ItemContent><ItemActions><span className="compact-folder-count vini-text-desktop-body-regular-500">{pluralRecords(count(folder.id))}</span><Icon name="right" size={16} /></ItemActions></Item><Menu label="Действия с папкой" trigger={<IconButton className="compact-folder-menu" icon="more" label={`Действия с папкой: ${folder.name}`} />}><MenuItem icon="edit" disabled={offline} onSelect={() => { setName(folder.name); setError(''); setEditing(folder); }}>Переименовать папку</MenuItem><MenuItem icon="delete" danger disabled={offline} onSelect={() => setDeleting(folder)}>Удалить папку</MenuItem></Menu></div>)}</ItemGroup>
    {!folders.length && <Empty icon="folder" title="Папок пока нет" description={canCreate ? 'Записи можно хранить в корне или создать папку для удобства.' : 'Записи можно хранить без папок.'} />}
    <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Создать папку' : 'Переименовать папку'} description={areaName(areaId, state)}><form onSubmit={e => { e.preventDefault(); const id = editing !== 'new' && editing ? editing.id : undefined; const validation = validateFolder(state, name, areaId, id); if (validation) { setError(validation); return; } dispatch({ type: 'save-folder', folder: { id: id ?? crypto.randomUUID(), name, areaId, server: state.server!.address } }); setEditing(null); notify(id ? 'Название папки сохранено' : 'Папка создана'); }}><Field label="Название папки" error={error}><Input data-vini-input="true" autoFocus aria-label="Название папки" maxLength={80} placeholder="Например, планирование" value={name} onChange={e => { setName(e.target.value); setError(''); }} /></Field><div className="modal-actions"><Button variant="ghost" onClick={() => setEditing(null)}>Отмена</Button><Button type="submit" variant="primary" disabled={offline || !name.trim()}>{editing === 'new' ? 'Создать папку' : 'Сохранить'}</Button></div></form></Modal>
    <Confirm open={Boolean(deleting)} onClose={() => setDeleting(null)} title="Удалить папку?" description={`Записи и черновики сохранятся ${areaId && areaId !== 'personal' ? 'в корне этого пространства' : 'без папки'}. Аудио, тексты и доступ к ним не изменятся.`} target={deleting?.name} danger confirm="Удалить папку" disabled={offline} onConfirm={() => { if (deleting) dispatch({ type: 'delete-folder', id: deleting.id }); setDeleting(null); notify('Папка удалена. Записи сохранены.'); }} />
  </div></div>;
}

function SettingsCard({ children }: { children: ReactNode }) {
  return <Card className="settings-group-card"><CardContent className="settings-group-content">{children}</CardContent></Card>;
}

function BrandColorControl({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const [hex, setHex] = useState(value);
  const [invalid, setInvalid] = useState(false);
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  function commit(candidate: string) {
    const color = normalizeBrandHex(candidate);
    setInvalid(!color);
    if (!color) return;
    setHex(color);
    if (color !== value) onChange(color);
  }

  return <div className="settings-control-row">
    <div><label htmlFor={id}><strong>Цвет бренда</strong></label><p id={hintId}>Выберите цвет или введите HEX.</p></div>
    <div className="settings-brand-color">
      <input className="settings-brand-picker" type="color" aria-label="Выбрать цвет бренда"
        value={value.toLowerCase()} onChange={event => commit(event.currentTarget.value)} />
      <Input id={id} data-vini-input="true" size="500" value={hex} placeholder="#5B51E6" spellCheck={false} autoComplete="off"
        aria-invalid={invalid || undefined} aria-describedby={invalid ? `${hintId} ${errorId}` : hintId}
        onChange={event => { setHex(event.currentTarget.value); setInvalid(false); }}
        onBlur={event => commit(event.currentTarget.value)}
        onKeyDown={event => {
          if (event.key === 'Enter') commit(event.currentTarget.value);
        }} />
      {invalid && <FieldError id={errorId} role="alert">Введите HEX, например #5B51E6.</FieldError>}
    </div>
  </div>;
}

function AppearanceSettings() {
  const appearance = useAppearance();
  const preview = new URLSearchParams(window.location.search).get('preview') === '1';
  const customBrand = appearance.colorway === 'custom';

  return <>
    <h2>Интерфейс и тема</h2>
    <p className="settings-intro">{preview
      ? 'В режиме просмотра оформление действует до перезагрузки.'
      : 'Оформление сохраняется в этом браузере.'}</p>
    <SettingsCard>
      <div className="settings-control-row">
        <div><strong>Тема</strong></div>
        <Select label="Тема оформления" value={appearance.theme}
          options={[{ value: 'light', label: 'Светлая' }, { value: 'dark', label: 'Тёмная' }]}
          onChange={theme => appearance.update({ theme: theme as 'light' | 'dark' })} />
      </div>
      <div className="settings-control-row">
        <div><strong>Брендовая палитра</strong></div>
        <Select label="Брендовая палитра" value={appearance.colorway} options={[
          { value: 'blue', label: 'VINi · Синяя' },
          { value: 'neutral', label: 'VINi · Нейтральная' },
          { value: 'orange', label: 'VINTEO · Оранжевая' },
          { value: 'custom', label: 'Свой цвет…' },
        ]} onChange={colorway => appearance.update({ colorway: colorway as AppearanceColorway })} />
      </div>
      {customBrand &&
        <BrandColorControl value={appearance.customBrandColor}
          onChange={customBrandColor => appearance.update({ customBrandColor })} />}
      <Toggle title="Применять цвет к основным поверхностям"
        description="Окрашивает фон приложения, рабочей области и карточек."
        checked={customBrand ? appearance.customBrandMain : appearance.presetBrandMain}
        onChange={checked => appearance.update(customBrand ? { customBrandMain: checked } : { presetBrandMain: checked })} />
      {!appearance.saved && !preview && <p role="alert">Оформление применено, но браузер не разрешил сохранить выбор. После перезагрузки он может сброситься.</p>}
    </SettingsCard>
  </>;
}

function ConnectionSettings({ onChange }: { onChange: () => void }) {
  const { state } = useStore();
  return <>
    <h2>Сервер организации</h2>
    <p className="settings-intro">Сохранённый адрес для демонстрационного подключения.</p>
    <SettingsCard>
      <div className="connection-card">
        <span className="connection-icon"><Icon name="organization" size={27} /></span>
        <div><h3>{state.server?.organization}</h3><p>{state.server?.address}</p></div>
        <Badge>Адрес сохранён</Badge>
      </div>
      <dl className="connection-facts">
        <div><dt>Способ входа</dt><dd>Демонстрационный SSO</dd></div>
        <div><dt>Учётная запись</dt><dd>{OWNER}</dd></div>
      </dl>
      <Button icon="database" onClick={onChange}>Изменить сервер</Button>
    </SettingsCard>
  </>;
}

function AccountSettings() {
  const { state, dispatch } = useStore();
  return <>
    <h2>Профиль</h2>
    <p className="settings-intro">Демонстрационная учётная запись.</p>
    <SettingsCard>
      <div className="settings-account">
        <Avatar name="Алексей Петров" size="large" />
        <div><h3>Алексей Петров</h3><p>{OWNER}</p><Badge>{state.server?.organization}</Badge></div>
      </div>
      <p className="settings-detail-copy">После выхода локальные записи и черновики остаются в этом браузере.</p>
      <Button icon="logout" onClick={() => dispatch({ type: 'sign-out' })}>Выйти из профиля</Button>
    </SettingsCard>
  </>;
}

function RecordingSettings() {
  return <>
    <h2>Микрофон</h2>
    <SettingsCard>
      <p className="settings-detail-copy">Диктофон запрашивает доступ к микрофону при начале записи. Разрешение можно изменить в настройках сайта в браузере.</p>
    </SettingsCard>
    <h3>Хранение и обработка</h3>
    <SettingsCard>
      <p className="settings-detail-copy">Аудио сохраняется в этом браузере. Если сервис обработки доступен, OpenAI распознаёт речь и формирует резюме по транскрипции.</p>
    </SettingsCard>
  </>;
}

function NotificationSettings() {
  const { openList } = useNav();
  return <>
    <h2>Статусы записей</h2>
    <SettingsCard>
      <p className="settings-detail-copy">Готовность записи и ошибки обработки отображаются в списке записей. Системные уведомления пока недоступны.</p>
      <Button icon="list" onClick={() => openList({ kind: 'all' })}>Открыть список записей</Button>
    </SettingsCard>
  </>;
}

function StorageSettings() {
  const { state } = useStore();
  const { go } = useNav();
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  const audioCount = state.records.filter(record => record.audioId).length;
  const draftCount = state.drafts.filter(draft => draft.capture).length;
  const hasLegacyFolders = state.folders.some(folder => folder.areaId === null && folder.server === state.server?.address);
  return <>
    <h2>В этом браузере</h2>
    <SettingsCard>
      <div className="storage-stat"><span><Icon name="waveform" />Записи диктофона</span><strong>{audioCount}</strong></div>
      <div className="storage-stat"><span><Icon name="microphone" />Черновики диктофона</span><strong>{draftCount}</strong></div>
      <div className="storage-stat"><span><Icon name="chat" />Диалоги текущего сервера</span><strong>{visibleDialogs(state).length}</strong></div>
    </SettingsCard>
    <h3>Диалоги Ассистента</h3>
    <SettingsCard>
      <p className="settings-detail-copy">{preview
        ? 'В режиме просмотра новые диалоги и изменения истории сбрасываются после перезагрузки.'
        : 'Диалоги и черновики Ассистента хранятся в этом браузере. Удалять диалоги можно по одному из истории.'}</p>
    </SettingsCard>
    {hasLegacyFolders && <>
      <h3>Папки</h3>
      <SettingsCard>
        <Button icon="folder" onClick={() => go({ page: 'folders', areaId: null })}>Папки без пространства</Button>
      </SettingsCard>
    </>}
  </>;
}

export function SettingsPage({ section = 'connection' }: { section?: string }) {
  const { state, dispatch } = useStore();
  const { go } = useNav();
  const [changeServer, setChangeServer] = useState(false);
  const localCount = state.records.filter(record => !isOnServer(record)).length;
  const draftCount = state.drafts.length;
  const selected = settingsSections.find(item => item.id === section) ?? settingsSections[0];

  function change() {
    dispatch({ type: 'server', server: null });
    go({ page: 'library', scope: { kind: 'all' } }, true);
  }

  return <div className="page-scroll settings-page">
    <div className="settings-content">
      <header className="settings-page-heading"><h1>{selected.label}</h1></header>
      <div className="settings-panel">
        {selected.id === 'appearance' && <AppearanceSettings />}
        {selected.id === 'account' && <AccountSettings />}
        {selected.id === 'connection' && <ConnectionSettings onChange={() => localCount || draftCount ? setChangeServer(true) : change()} />}
        {selected.id === 'recording' && <RecordingSettings />}
        {selected.id === 'notifications' && <NotificationSettings />}
        {selected.id === 'storage' && <StorageSettings />}
      </div>
      <p className="version-label">VINTEO Тезис · 1.0.0</p>
    </div>
    <ServerChangeDialog open={changeServer} onClose={() => setChangeServer(false)}
      target={`Локальных записей: ${localCount}. Черновиков: ${draftCount}.`}
      onConfirm={() => { setChangeServer(false); change(); }} />
  </div>;
}
