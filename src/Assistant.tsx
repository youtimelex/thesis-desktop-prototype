import { PageHeader, PanelHeader } from './PageHeader.tsx';
import { createPortal } from 'react-dom';
import { Item, ItemMedia, ItemContent, ItemTitle, ItemDescription, Checkbox, Empty as VEmpty, EmptyHeader, EmptyDescription, Combobox, ComboboxInput, ComboboxContent, ComboboxList, ComboboxItem, ComboboxEmpty, InputGroupInput, Message, MessageGroup, MessageContent, MessageFooter, MessageHeader, Bubble, BubbleContent, Button as VButton, Alert, AlertTitle, AlertDescription, AlertAction, Marker, MarkerContent, DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuGroup, DropdownMenuLabel, Heading, Text, Collapsible, CollapsibleTrigger, CollapsibleContent } from '@vini-ds/ui';
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentGroup, AttachmentMedia, AttachmentTitle, InputGroup, PromptComposer, PromptComposerParameterLabel, InputGroupAddon, InputGroupButton, Input, Textarea, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger, type PromptComposerProps } from '@vini-ds/ui';
import { DropdownMenuRadioGroup, DropdownMenuRadioItem, ScrollArea } from '@vini-ds/ui';
import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { assistantSkills, useAssistantDraftTools } from './AssistantDraftTools.tsx';
import './record-history.css';
import './assistant-list.css';
import { OWNER } from './fixtures.ts';
import { areaAvailable, areaName, canRead, dateLabel, dialogMatchesSearch, dialogTitle, isAssistantPickerTrigger, isOnServer, pluralRecords, recordDialogs, recordInSourceScope, scopeLabel, scopeMaterials, scopeRecords, sourceError, sourceSnapshot, turnAccessible, usedSources, visibleDialogs, workspaceList } from './model.ts';
import { useNav } from './navigation.tsx';
import { useStore } from './store.tsx';
import { liveModel } from './assistantApi.ts';
import { useAssistantDictation } from './useAssistantDictation.ts';
import { Button, Confirm, Empty, Field, Icon, IconButton, Markdown, Menu, MenuItem, Modal, SecondaryPane, Select } from './ui.tsx';
import type { AssistantDialog, AssistantSkill, Recording, Scope, Snapshot, Turn } from './types.ts';

const draftLimit = 2000;
const maxAttachments = 3;
const dictationExample = 'Какие следующие шаги обсудили?';
const demoModelName = 'Модель Тезиса';
const sourcePlural = new Intl.PluralRules('ru');
const starterQuestions = [
  { title: 'Кратко о главном', text: 'Кратко по выбранным записям', icon: 'summarize' },
  { title: 'Принятые решения', text: 'Какие решения приняты?', icon: 'checklist' },
  { title: 'Следующие шаги', text: dictationExample, icon: 'arrow_forward' },
];

function dayLabel(date: number) {
  const d = new Date(date); const today = new Date(); const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  return d.toDateString() === today.toDateString() ? 'Сегодня' : d.toDateString() === yesterday.toDateString() ? 'Вчера' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

function AnswerFooter({ children, sources, restoreOpen, renderSource }: {
  children: ReactNode;
  sources: Snapshot[];
  restoreOpen: boolean;
  renderSource: (source: Snapshot) => ReactNode;
}) {
  const [open, setOpen] = useState(restoreOpen);
  const count = sources.length;
  const multiple = count > 1;
  const plural = sourcePlural.select(count);
  const footer = <MessageFooter className="answer-action-row">
    {children}
    {multiple ? <CollapsibleTrigger render={<VButton size="400" variant="pseudo" startIcon="source"
      endIcon={open ? 'keyboard_arrow_up' : 'keyboard_arrow_down'} />}>
      {count} {plural === 'one' ? 'источник' : plural === 'few' ? 'источника' : 'источников'}
    </CollapsibleTrigger> : sources[0] && <span className="answer-sources answer-source-inline">{renderSource(sources[0])}</span>}
  </MessageFooter>;
  if (!multiple) return footer;
  return <Collapsible open={open} onOpenChange={setOpen} className="answer-source-disclosure">
    {footer}
    <CollapsibleContent>
      <ul className="answer-sources answer-source-list" role="list" aria-label="Источники ответа">
        {sources.map(source => <li key={source.recordId}>{renderSource(source)}</li>)}
      </ul>
    </CollapsibleContent>
  </Collapsible>;
}

/** One history control, with the owning surface supplying its scope and actions. */
function DialogHistoryMenu({ dialog, dialogs, onChoose, onNew, onAll, newDisabled = false, record = false }: {
  dialog?: AssistantDialog;
  dialogs: AssistantDialog[];
  onChoose: (id: string) => void;
  onNew: () => void;
  onAll?: () => void;
  newDisabled?: boolean;
  record?: boolean;
}) {
  const label = dialog ? dialogTitle(dialog) : 'Диалог недоступен';
  const menuLabel = record ? 'История диалогов по записи' : 'История диалогов';
  const newDialogHintId = useId();

  return <DropdownMenu modal={false}>
    <TooltipProvider><Tooltip>
      <TooltipTrigger render={<DropdownMenuTrigger render={<VButton size="500" variant="text"
        className="assistant-dialog-trigger" endIcon="keyboard_arrow_down" aria-label={`${menuLabel}: ${label}`} />}>
        {label}
      </DropdownMenuTrigger>} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip></TooltipProvider>
    <DropdownMenuContent className="assistant-dialog-menu" align={record ? 'end' : 'start'}>
      <DropdownMenuGroup>
        {onAll && <DropdownMenuItem onClick={onAll}><Icon name="list" size={18} />Все диалоги</DropdownMenuItem>}
        <DropdownMenuItem disabled={newDisabled} onClick={onNew} aria-label="Новый диалог"
          aria-describedby={newDisabled ? newDialogHintId : undefined}>
          <Icon name="plus" size={18} />
          <span>
            Новый диалог
            {newDisabled && <Text as="span" id={newDialogHintId} className="assistant-dialog-menu-hint"
              token="desktop/caption/regular/400">Сначала начните текущий диалог</Text>}
          </span>
        </DropdownMenuItem>
      </DropdownMenuGroup>
      {dialogs.length > 0 && <>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>История диалогов</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={dialog?.id ?? ''} onValueChange={onChoose}>
            {dialogs.map(d => <DropdownMenuRadioItem key={d.id} value={d.id} closeOnClick>
              <span className="assistant-dialog-menu-title" title={dialogTitle(d)}>{dialogTitle(d)}</span>
              <time className="assistant-dialog-menu-date vini-text-desktop-caption-regular-400"
                dateTime={new Date(d.updatedAt).toISOString()}>{dayLabel(d.updatedAt)}</time>
            </DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </>}
    </DropdownMenuContent>
  </DropdownMenu>;
}

function DialogActions({ dialog, active }: { dialog: AssistantDialog; active: boolean }) {
  const { dispatch, notify } = useStore(); const { go, route } = useNav();
  const [action, setAction] = useState<'rename' | 'delete' | null>(null); const [title, setTitle] = useState('');
  return <><Menu label="Действия с диалогом" trigger={<IconButton icon="more" label={`Действия с диалогом: ${dialogTitle(dialog)}`} />}><MenuItem icon="edit" onSelect={() => { setTitle(dialogTitle(dialog)); setAction('rename'); }}>Переименовать диалог</MenuItem><MenuItem icon="delete" danger onSelect={() => setAction('delete')}>Удалить диалог</MenuItem></Menu>
    <Modal open={action === 'rename'} onClose={() => setAction(null)} title="Название диалога"><form onSubmit={e => { e.preventDefault(); if (!title.trim()) return; dispatch({ type: 'update-dialog', id: dialog.id, patch: { title: title.trim(), customTitle: true }, now: Date.now() }); setAction(null); notify('Название диалога изменено'); }}><Field label="Название"><Input data-vini-input="true" autoFocus aria-label="Название диалога" maxLength={90} value={title} onChange={e => setTitle(e.target.value)} /></Field><div className="modal-actions"><Button variant="ghost" onClick={() => setAction(null)}>Отмена</Button><Button type="submit" variant="primary" disabled={!title.trim()}>Сохранить</Button></div></form></Modal>
    <Confirm open={action === 'delete'} onClose={() => setAction(null)} title="Удалить диалог?" target={dialogTitle(dialog)} description="Переписка и черновик удалятся с этого устройства. Записи-источники останутся. Восстановить диалог нельзя." danger confirm="Удалить диалог" onConfirm={() => { dispatch({ type: 'delete-dialog', id: dialog.id }); setAction(null); if (active) go({ page: 'assistant', listScope: route.page==='assistant'?route.listScope:undefined, listSearch:route.page==='assistant'?route.listSearch:undefined }); notify('Диалог удалён'); }} />
  </>;
}

function SourcePicker({ dialog, open, onClose, onOpenPinnedRecord }: {
  dialog: AssistantDialog;
  open: boolean;
  onClose: () => void;
  onOpenPinnedRecord?: () => void;
}) {
  const { state, dispatch } = useStore();
  const sourceId = useId();
  const [scope, setScope] = useState<Scope>(dialog.scope); const [query, setQuery] = useState('');
  const locked = dialog.turns.length > 0 || Boolean(dialog.recordContextId);
  useEffect(() => { if (open) { setScope({ ...dialog.scope, recordIds: [...dialog.scope.recordIds] }); setQuery(''); } }, [open, dialog.id]);
  const selected = scope.mode === 'auto' ? scopeRecords(state, scope).map(r => r.id) : scope.recordIds;
  const candidates = state.records.filter(r => canRead(state, r) && isOnServer(r) && recordInSourceScope(r, scope));
  const shown = candidates.filter(r => r.title.toLocaleLowerCase('ru-RU').includes(query.toLocaleLowerCase('ru-RU')));
  const searching = Boolean(query.trim());
  const shownAvailable = shown.filter(sourceSnapshot);
  const selectedShown = shown.filter(r => selected.includes(r.id)).length;
  const selectedShownAvailable = shownAvailable.filter(r => selected.includes(r.id)).length;
  const selectShown = () => setScope({ ...scope, mode: 'explicit', recordIds: Array.from(new Set([...selected, ...shownAvailable.map(r => r.id)])) });
  const clearShown = () => { const shownIds = new Set(shown.map(r => r.id)); setScope({ ...scope, mode: 'explicit', recordIds: selected.filter(id => !shownIds.has(id)) }); };
  const outside = selected.filter(id => !candidates.some(r => r.id === id));
  const folders = state.folders.filter(f => f.areaId === (scope.areaId === 'legacy' ? null : scope.areaId) && f.server === state.server?.address);
  const hasLegacy = state.folders.some(f => f.areaId === null && f.server === state.server?.address);
  const areaOptions = [{ value: 'all', label: 'Все доступные записи' }, { value: 'personal', label: 'Личное' }, ...workspaceList(state).map(w => ({ value: w.id, label: w.name })), ...(hasLegacy ? [{ value: 'legacy', label: 'Папки без пространства' }] : [])];
  const folderRootLabel = scope.areaId === 'personal' || scope.areaId === 'legacy' ? 'Без папки' : 'В корне пространства';
  const changed = JSON.stringify(scope) !== JSON.stringify(dialog.scope);
  const apply = () => { if (changed && !locked) dispatch({ type: 'update-dialog', id: dialog.id, patch: { scope }, now: Date.now() }); onClose(); };
  return <Modal open={open} onClose={onClose} title="Источники ответа" description={locked ? 'Источники закреплены за диалогом. Чтобы выбрать другие, начните новый диалог.' : 'Уточните, по каким записям искать ответ. Выбор не изменяет доступ к записям.'} wide>
    {locked ? <>
      <div className="source-list-heading"><h3>{scopeLabel(state, dialog.scope)}</h3><span className="muted-copy">{dialog.scope.mode === 'auto' ? 'Все доступные записи, включая новые' : pluralRecords(selected.length)}</span></div>
      <div className="source-records" role="list" aria-label="Выбранные источники">{selected.map(recordId => {
        const record = state.records.find(r => r.id === recordId);
        return <Item key={recordId} role="listitem" size="sm"><ItemMedia><Icon name={record?.source === 'conference' ? 'conference' : 'file'} size={18}/></ItemMedia><ItemContent><ItemTitle>{record?.title ?? 'Запись недоступна'}</ItemTitle></ItemContent></Item>;
      })}{!selected.length && <VEmpty><EmptyHeader><EmptyDescription>Нет доступных записей.</EmptyDescription></EmptyHeader></VEmpty>}</div>
      <div className="modal-actions">
        {onOpenPinnedRecord && <VButton variant="secondary" onClick={onOpenPinnedRecord}>Открыть запись</VButton>}
        <Button variant="primary" onClick={onClose}>Готово</Button>
      </div>
    </> : <>
      <div className="source-scope-fields"><div className="field"><label className="field-label" htmlFor={`${sourceId}-area`}>Область поиска</label><Combobox items={areaOptions} value={areaOptions.find(option => option.value === scope.areaId) ?? null} isItemEqualToValue={(a, b) => a.value === b.value} itemToStringLabel={option => option.label} itemToStringValue={option => option.value} onValueChange={option => { if (option) setScope({ mode: 'auto', areaId: option.value, recordIds: [] }); }}><ComboboxInput data-vini-input="true" id={`${sourceId}-area`} showTrigger triggerLabel="Показать области поиска" placeholder="Найти пространство" /><ComboboxContent><ComboboxEmpty>Ничего не найдено</ComboboxEmpty><ComboboxList>{(option: { value: string; label: string }) => <ComboboxItem key={option.value} value={option}>{option.label}</ComboboxItem>}</ComboboxList></ComboboxContent></Combobox></div>{scope.areaId !== 'all' && <div className="field"><span className="field-label">Папка</span><Select label="Папка для ответа" value={scope.folderId ?? 'all'} options={[{ value: 'all', label: 'Все папки и корень' }, { value: 'root', label: folderRootLabel }, ...folders.map(f => ({ value: f.id, label: f.name }))]} onChange={folderId => setScope({ ...scope, mode: 'auto', folderId: folderId === 'all' ? undefined : folderId, recordIds: [] })} /></div>}</div>
      <div className="source-list-heading"><h3>Записи <span>{selected.length}</span></h3><div className="source-list-actions">{searching ? <>{selectedShownAvailable < shownAvailable.length && <VButton type="button" size="400" variant="text" onClick={selectShown}>Выбрать найденные</VButton>}{selectedShown > 0 && <VButton type="button" size="400" variant="text" onClick={clearShown}>Снять выбор с найденных</VButton>}</> : <>{scope.mode !== 'auto' && <VButton type="button" size="400" variant="text" onClick={() => setScope({ ...scope, mode: 'auto', recordIds: [] })}>Выбрать все в области</VButton>}{selected.length > 0 && <VButton type="button" size="400" variant="text" onClick={() => setScope({ ...scope, mode: 'explicit', recordIds: [] })}>Снять выбор со всех</VButton>}</>}</div></div>
      <div className="search-input source-search"><Icon name="search" size={18} /><Input data-vini-input="true" aria-label="Найти запись-источник" placeholder="Найти запись" value={query} onChange={e => setQuery(e.target.value)} /></div>
      <div className="source-records">{shown.map(record => { const snapshot = sourceSnapshot(record); const checked = selected.includes(record.id); const id = `${sourceId}-record-${record.id}`; return <div key={record.id} className="source-record source-record--vini" onClick={event => { if (event.target === event.currentTarget && (snapshot || checked)) setScope({ ...scope, mode: 'explicit', recordIds: checked ? selected.filter(value => value !== record.id) : [...selected, record.id] }); }}><Checkbox id={id} checked={checked} disabled={!snapshot && !checked} onCheckedChange={next => setScope({ ...scope, mode: 'explicit', recordIds: next ? [...selected, record.id] : selected.filter(value => value !== record.id) })}/><label htmlFor={id}><span><strong>{record.title}</strong><small className="vini-text-desktop-caption-regular-400">{snapshot ? `${dateLabel(record.createdAt, false)} · ${snapshot.material === 'summary' ? 'Резюме' : 'Транскрипция'}${snapshot.notice ? ` · ${snapshot.notice}` : ` · версия ${snapshot.revision}`}` : record.noSpeech ? 'Речь не обнаружена' : 'Текст пока недоступен'}</small></span><Icon name={record.source === 'conference' ? 'conference' : 'file'} size={18} /></label></div>; })}{outside.map(recordId => { const id = `${sourceId}-outside-${recordId}`; return <div key={recordId} className="source-record source-record--vini" onClick={event => { if (event.target === event.currentTarget) setScope({ ...scope, mode: 'explicit', recordIds: selected.filter(value => value !== recordId) }); }}><Checkbox id={id} checked onCheckedChange={() => setScope({ ...scope, mode: 'explicit', recordIds: selected.filter(value => value !== recordId) })}/><label htmlFor={id}><span><strong>{state.records.find(r => r.id === recordId)?.title ?? 'Запись недоступна'}</strong><small className="vini-text-desktop-caption-regular-400">Вне выбранной области · нажмите, чтобы исключить</small></span></label></div>; })}{!shown.length && !outside.length && <VEmpty><EmptyHeader><EmptyDescription>{query ? 'Записи не найдены. Измените запрос.' : 'В этой области пока нет записей.'}</EmptyDescription></EmptyHeader></VEmpty>}</div>
      <div className="modal-actions modal-actions--spread"><span className="muted-copy">{scope.mode === 'auto' ? 'Все доступные записи, включая новые' : pluralRecords(selected.length)}</span><div><Button variant="ghost" onClick={onClose}>Отмена</Button><Button variant="primary" onClick={apply}>Применить</Button></div></div>
    </>}
  </Modal>;
}

export function RecordAssistant({ recordId }: { recordId: string }) {
  const { state, dispatch } = useStore();
  const { openDialog } = useNav();
  const [toolbarHost, setToolbarHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { setToolbarHost(document.getElementById('record-dialog-toolbar-slot')); }, [recordId]);
  const record = state.records.find(r => r.id === recordId);
  const dialogs = recordDialogs(state, recordId);
  const selectionKey = `thesis-home-record-dialog:${JSON.stringify([state.server?.address, OWNER, recordId])}`;
  const persistSelection = new URLSearchParams(window.location.search).get('preview') !== '1';
  const [selection, setSelection] = useState<{ key: string; id: string | null }>(() => {
    if (!persistSelection) return { key: selectionKey, id: null };
    try { return { key: selectionKey, id: localStorage.getItem(selectionKey) }; } catch { return { key: selectionKey, id: null }; }
  });
  const savedId = selection.key === selectionKey ? selection.id : null;
  const dialog = dialogs.find(d => d.id === savedId) ?? dialogs[0];
  const available = Boolean(record && canRead(state, record));
  useEffect(() => {
    if (selection.key !== selectionKey) {
      let id: string | null = null; try { if (persistSelection) id = localStorage.getItem(selectionKey); } catch { /* Session-only selection if storage is unavailable. */ }
      setSelection({ key: selectionKey, id });
    }
  }, [persistSelection, selectionKey, selection.key]);
  useEffect(() => {
    if (available && !dialog) dispatch({ type: 'ensure-record-dialog', recordId, dialogId: crypto.randomUUID(), now: Date.now() });
  }, [available, dialog?.id, recordId, dispatch]);
  const choose = (id: string) => {
    setSelection({ key: selectionKey, id });
    try { if (persistSelection) localStorage.setItem(selectionKey, id); } catch { /* Drafts remain in the application store. */ }
  };
  const newDialog = () => {
    if (!available || !dialog?.turns.length) return;
    const empty = dialogs.find(d => !d.turns.length);
    if (empty) { choose(empty.id); return; }
    const id = crypto.randomUUID();
    dispatch({ type: 'ensure-record-dialog', recordId, dialogId: id, now: Date.now(), fresh: true });
    choose(id);
  };
  if (!available) return <div className="record-chat-placeholder"><Empty icon="warning" title="Диалог недоступен" description="Подключитесь к исходному серверу записи, чтобы открыть диалог." /></div>;
  if (!dialog) return <div className="record-chat-placeholder" role="status">Подготавливаем диалог…</div>;
  const toolbar = <div className="record-dialog-toolbar">
    <DialogHistoryMenu dialog={dialog} dialogs={dialogs} onChoose={choose} onNew={newDialog} newDisabled={!dialog.turns.length} record/>
    <IconButton icon="arrowRight" label="Открыть этот диалог в Ассистенте" onClick={() => openDialog(dialog.id)}/>
  </div>;
  return <div className="record-assistant-workspace">{toolbarHost ? createPortal(toolbar, toolbarHost) : toolbar}<Assistant key={dialog.id} id={dialog.id} embeddedRecordId={recordId} /></div>;
}

function AssistantAccess({ onClose, finalFocus }: { onClose: () => void; finalFocus: RefObject<HTMLButtonElement> }) {
  const { assistantApi } = useStore();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);

  async function connect() {
    if (request.current || !code.trim()) return;
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    setError('');
    try {
      await assistantApi.grantAccess(code.trim(), controller.signal);
      if (!controller.signal.aborted) onClose();
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof TypeError ? 'Сервис Ассистента недоступен. Попробуйте ещё раз.'
        : cause instanceof Error ? cause.message : 'Не удалось проверить код.');
    } finally {
      request.current = undefined;
      if (!controller.signal.aborted) setChecking(false);
    }
  }

  return <Modal open onClose={onClose} finalFocus={finalFocus} title="Подключить GPT-6.2 Sol"
    description="При использовании модели OpenAI получает вопрос, выбранные материалы и звук диктовки. Код действует до перезагрузки страницы.">
    <form onSubmit={event => { event.preventDefault(); void connect(); }}>
      <Field label="Код доступа" error={error}>
        <Input data-vini-input="true" type="password" size="500" autoComplete="off" autoFocus maxLength={256} value={code} readOnly={checking}
          showPasswordLabel="Показать код" hidePasswordLabel="Скрыть код"
          onChange={event => { setCode(event.target.value); setError(''); }} />
      </Field>
      <div className="modal-actions">
        <Button variant="ghost" onClick={onClose}>Отмена</Button>
        <VButton type="submit" variant="secondary" size="500" disabled={checking || !code.trim()}>{checking ? 'Проверяем…' : 'Подключить'}</VButton>
      </div>
    </form>
  </Modal>;
}

export default function Assistant({ id, embeddedRecordId }: { id?: string; embeddedRecordId?: string }) {
  const { state, dispatch, notify, assistantApi } = useStore(); const { route, go, back, returnTarget, openDialog, dialogView, saveDialogView, startDialog } = useNav();
  const assistantApiEnabled = Boolean(assistantApi.connection);
  const embedded = Boolean(embeddedRecordId);
  const [query, setQuery] = useState('');
  const dialogSearchRef = useRef<HTMLInputElement>(null);
  const origin = !embedded && route.page==='assistant' ? route.listScope : undefined;
  const originSearch = route.page==='assistant' && route.listSearch;
  const originAvailable = Boolean(origin?.areaId && areaAvailable(state,origin.areaId));
  const dialogs = visibleDialogs(state).filter(d=>!origin || d.scope.areaId===origin.areaId && (origin.kind!=='folder'||d.scope.folderId===origin.folderId));
  const matchingDialogs = dialogs.filter(d => dialogMatchesSearch(state, d, query));
  const dialog = state.dialogs.find(d => d.id === id && d.server === state.server?.address && d.owner === OWNER);
  const pinnedRecordId = dialog?.scope.mode === 'explicit' && dialog.scope.recordIds.length === 1 ? dialog.scope.recordIds[0] : undefined;
  const pinnedRecord = state.records.find(record => record.id === pinnedRecordId && canRead(state, record) && isOnServer(record));
  const liveReplies = assistantApiEnabled && Boolean(dialog);
  const modelName = liveReplies ? liveModel : demoModelName;
  const menuDialogs = dialog && !dialogs.some(d => d.id === dialog.id) ? [dialog, ...dialogs] : dialogs;
  const startContextDialog = () => startDialog(origin ? {mode:'auto',areaId:origin.areaId!,folderId:origin.kind==='folder'?origin.folderId:undefined,recordIds:[]} : undefined);
  const sourceMismatch = Boolean(origin && dialog && (dialog.scope.areaId!==origin.areaId || origin.kind==='folder' && dialog.scope.folderId!==origin.folderId));
  const linkedRecord = embeddedRecordId ? state.records.find(r => r.id === embeddedRecordId) : undefined;
  const [sources, setSources] = useState(false); const [copyText, setCopyText] = useState<string | null>(null);
  const [connectModel, setConnectModel] = useState(false);
  const [demoDictation, setDemoDictation] = useState<'listening' | 'processing' | 'review' | null>(null);
  const [readingFiles, setReadingFiles] = useState(false);
  const composerHintId = useId();
  const draftCounterId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const sourceTrigger = useRef<HTMLButtonElement>(null);
  const modelTrigger = useRef<HTMLButtonElement>(null);
  const conversation = useRef<HTMLDivElement>(null); const composer = useRef<HTMLTextAreaElement>(null); const latestQuestion = useRef<HTMLDivElement>(null);
  const conversationContent = useRef<HTMLDivElement>(null);
  const restoredSource = useRef(false); const turnCount = dialog?.turns.length ?? 0;
  const followReply = useRef(true);
  const previousTurns = useRef({ id, count: turnCount });
  useLayoutEffect(() => {
    if (composer.current) composer.current.maxLength = draftLimit;
  }, [dialog?.id]);

  useEffect(() => {
    const viewport = conversation.current;
    const content = conversationContent.current;
    if (!viewport || !content || typeof ResizeObserver === 'undefined') return;
    // VINi alpha.20 remeasures on viewport resize or scroll. Notify it when only the messages change height.
    const observer = new ResizeObserver(() => viewport.dispatchEvent(new Event('scroll')));
    observer.observe(content);
    return () => observer.disconnect();
  }, [dialog?.id]);

  useLayoutEffect(() => {
    const viewport = conversation.current; if (!viewport || !id) return;
    const saved = dialogView(id); restoredSource.current = Boolean(saved?.anchorTurnId || saved?.sourceRecordId);
    if (saved) {
      viewport.scrollTop = saved.scrollTop;
      const anchor = saved.anchorTurnId ? Array.from(viewport.querySelectorAll<HTMLElement>('[data-turn-id]')).find(node => node.dataset.turnId === saved.anchorTurnId) : undefined;
      if (anchor && saved.anchorOffset !== undefined) viewport.scrollTop += anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top - saved.anchorOffset;
      const source = anchor && saved.sourceRecordId ? Array.from(anchor.querySelectorAll<HTMLButtonElement>('[data-source-record-id]')).find(node => node.dataset.sourceRecordId === saved.sourceRecordId) : undefined;
      const target = source ?? (saved.sourceRecordId ? sourceTrigger.current : null);
      if (target && !embedded) requestAnimationFrame(() => target.focus({ preventScroll: true }));
    } else if (turnCount && latestQuestion.current) {
      viewport.scrollTop += latestQuestion.current.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 28;
    }
    previousTurns.current = { id, count: turnCount };
  }, [id]);
  useLayoutEffect(() => {
    const previous = previousTurns.current;
    if (id && previous.id === id && turnCount > previous.count && conversation.current && latestQuestion.current) conversation.current.scrollTop += latestQuestion.current.getBoundingClientRect().top - conversation.current.getBoundingClientRect().top - 28;
    previousTurns.current = { id, count: turnCount };
  }, [id, turnCount]);
  useEffect(() => { if (id) { setSources(false); setDemoDictation(null); if (!embedded && !restoredSource.current) requestAnimationFrame(() => composer.current?.focus({ preventScroll: true })); } }, [id, embedded]);

  const setDraft = (draft: string) => {
    if (dialog) dispatch({ type: 'update-dialog', id: dialog.id, patch: { draft }, now: Date.now() });
  };
  const insertTranscript = (transcript: string) => {
    if (!dialog) return false;
    const combined = dialog.draft ? `${dialog.draft}\n${transcript}` : transcript;
    if (assistantApiEnabled && combined.length > draftLimit) return false;
    setDraft(combined.slice(0, draftLimit));
    requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }));
    return true;
  };

  const offline = state.settings.network === 'offline'; const pendingTurn = dialog?.turns.find(t => t.status === 'pending'); const invalid = dialog ? sourceError(state, dialog.scope) : null;
  const liveVoice = useAssistantDictation(dialog?.id, assistantApi.connection, !offline && !pendingTurn && state.authenticated, insertTranscript);
  const dictation = assistantApiEnabled ? liveVoice.dictation?.phase : demoDictation;
  const pendingId = pendingTurn?.id;
  const pendingAnswer = pendingTurn?.answer;
  const previousReply = useRef<{ dialogId?: string; turnId?: string }>({});
  useEffect(() => { if (pendingId) setDemoDictation(null); }, [pendingId]);
  useLayoutEffect(() => {
    const previous = previousReply.current;
    previousReply.current = { dialogId: id, turnId: pendingId };
    const viewport = conversation.current;
    if (!viewport || !followReply.current || previous.dialogId !== id) return;
    if (pendingAnswer || (previous.turnId && !pendingId)) viewport.scrollTop = viewport.scrollHeight;
  }, [id, pendingId, pendingAnswer]);
  useEffect(() => {
    if (demoDictation !== 'processing') return;
    const timer = window.setTimeout(() => setDemoDictation(current => current === 'processing' ? 'review' : current), 450);
    return () => window.clearTimeout(timer);
  }, [demoDictation]);
  const sourcesLocked = Boolean(dialog && (dialog.turns.length > 0 || dialog.recordContextId));
  const hasAttachments = Boolean(dialog?.draftAttachments?.length);
  const send = () => {
    if (!dialog || (!dialog.draft.trim() && !hasAttachments) || pendingTurn || offline || readingFiles || dictation) return;
    if (invalid) { if (!embedded) setSources(true); return; }
    dispatch({
      type: 'send', id: dialog.id, turnId: crypto.randomUUID(), now: Date.now(),
      apiAttempt: liveReplies ? crypto.randomUUID() : undefined,
      failOnce: new URLSearchParams(location.search).get('assistant-outcome') === 'error' && !dialog.turns.length,
    });
  };
  const retry = (turn: Turn) => {
    if (!dialog) return;
    dispatch({ type: 'retry-turn', id: dialog.id, turnId: turn.id, now: Date.now(),
      apiAttempt: liveReplies ? crypto.randomUUID() : undefined });
  };
  const stop = (turn: Turn) => { if (dialog) dispatch({ type: 'stop-turn', id: dialog.id, turnId: turn.id, now: Date.now(), visibleLength: turn.answer.length }); };
  const cancelDictation = assistantApiEnabled ? liveVoice.cancel : () => setDemoDictation(null);
  const finishLabel = assistantApiEnabled ? 'Вставить распознанный текст' : 'Вставить пример';
  let voiceAction: PromptComposerProps['voiceAction'];
  if (dictation === 'listening') {
    voiceAction = {
      state: 'listening',
      status: assistantApiEnabled ? 'Записываем голос…' : 'Демо диктовки',
      hideStatus: assistantApiEnabled,
      ...(liveVoice.dictation?.phase === 'listening' ? { samples: liveVoice.dictation.samples } : { level: 0.55 }),
      finishLabel: 'Завершить диктовку',
      micLabel: assistantApiEnabled ? 'Завершить запись и добавить текст в черновик' : 'Завершить запись и посмотреть текст',
      cancelLabel: 'Отменить диктовку',
      onFinish: assistantApiEnabled ? liveVoice.finish : () => setDemoDictation('processing'),
      onCancel: cancelDictation,
    };
  } else if (dictation === 'starting' || dictation === 'processing') {
    voiceAction = {
      state: 'processing',
      status: dictation === 'starting' ? 'Подключаем микрофон…' : assistantApiEnabled ? 'Распознаём речь…' : 'Подготавливаем пример текста…',
      finishLabel,
      cancelLabel: 'Отменить диктовку',
      onCancel: cancelDictation,
    };
  } else if (dictation === 'review') {
    const transcript = liveVoice.dictation?.phase === 'review' ? liveVoice.dictation.transcript : dictationExample;
    voiceAction = {
      state: 'review',
      status: assistantApiEnabled ? 'Расшифровка превышает лимит черновика' : 'Пример распознанного текста',
      transcript,
      finishLabel: assistantApiEnabled ? 'Скопировать расшифровку' : finishLabel,
      cancelLabel: assistantApiEnabled ? 'Закрыть расшифровку' : 'Отменить диктовку',
      onFinish: () => {
        if (assistantApiEnabled) void copy(transcript, 'Расшифровка скопирована');
        else if (insertTranscript(transcript)) cancelDictation();
      },
      onCancel: cancelDictation,
    };
  } else if (!pendingTurn && !(assistantApiEnabled && offline)) {
    voiceAction = { state: 'idle', label: 'Голосовой ввод', onStart: assistantApiEnabled ? liveVoice.start : () => setDemoDictation('listening') };
  }
  const setSkill = (skill?: AssistantSkill) => {
    if (dialog) dispatch({ type: 'update-dialog', id: dialog.id, patch: { skill }, now: Date.now() });
  };
  const sourceRecords = dialog && !dictation ? (sourcesLocked ? scopeRecords(state, dialog.scope).filter(sourceSnapshot)
    : state.records.filter(record => canRead(state, record) && isOnServer(record) && recordInSourceScope(record, dialog.scope) && sourceSnapshot(record))) : [];
  const draftTools = useAssistantDraftTools({
    draft: dialog?.draft ?? '',
    records: sourceRecords,
    input: composer,
    onChoose: (option, draft) => {
      if (!dialog) return;
      const patch: Partial<Pick<AssistantDialog, 'draft' | 'scope' | 'skill'>> = { draft: draft.slice(0, draftLimit) };
      if (option.kind === 'skill') patch.skill = option.id;
      if (option.kind === 'record' && !sourcesLocked) {
        const previous = dialog.scope.mode === 'explicit' ? dialog.scope.recordIds : [];
        patch.scope = { ...dialog.scope, mode: 'explicit', recordIds: [...new Set([...previous, option.id])] };
      }
      dispatch({ type: 'update-dialog', id: dialog.id, patch, now: Date.now() });
    },
  });
  const addFiles = async (files: File[]) => {
    if (!dialog || !files.length || readingFiles) return;
    const available = maxAttachments - (dialog.draftAttachments?.length ?? 0);
    setReadingFiles(true);
    try {
      const accepted = files.filter(file => /\.txt$/i.test(file.name) && file.size > 0 && file.size <= 16_384);
      if (accepted.length !== files.length || accepted.length > available) {
        notify('Можно приложить до трёх непустых файлов TXT размером до 16 КБ каждый.');
      }
      const attachments = await Promise.all(accepted.slice(0, available).map(async file => ({
        id: crypto.randomUUID(), name: file.name, text: await file.text(),
      })));
      if (attachments.length) dispatch({ type: 'add-assistant-attachments', id: dialog.id, attachments });
    } catch {
      notify('Не удалось прочитать файл. Попробуйте выбрать его ещё раз.');
    } finally {
      setReadingFiles(false);
    }
  };
  const atDraftLimit = Boolean(dialog && dialog.draft.length >= draftLimit * 0.8);
  const skillLabel = assistantSkills.find(skill => skill.id === dialog?.skill)?.label ?? 'Навык не выбран';
  const copy = async (text: string, success = 'Ответ скопирован') => { try { await navigator.clipboard.writeText(text); notify(success); } catch { setCopyText(text); } };
  const openSourceRecord = (source: Pick<Snapshot, 'recordId' | 'material'>) => {
    const section = source.material === 'transcript' ? 'transcript' : 'summary';
    if (embedded && source.recordId === embeddedRecordId && route.page === 'meeting') go({ page: 'meeting', id: route.id, section });
    else go({ page: 'record', id: source.recordId, section });
  };
  const openSource = (event: MouseEvent<HTMLElement>, turn: Turn, source: Snapshot) => {
    if (!dialog) return;
    const viewport = conversation.current; const anchor = event.currentTarget.closest<HTMLElement>('[data-turn-id]');
    if (viewport && anchor) saveDialogView(dialog.id, { scrollTop: viewport.scrollTop, anchorTurnId: turn.id, anchorOffset: anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top, sourceRecordId: source.recordId });
    openSourceRecord(source);
  };
  const openPinnedRecord = (record: Recording) => {
    if (!dialog) return;
    saveDialogView(dialog.id, {
      scrollTop: conversation.current?.scrollTop ?? 0,
      anchorTurnId: undefined,
      anchorOffset: undefined,
      sourceRecordId: record.id,
    });
    setSources(false);
    openSourceRecord(sourceSnapshot(record) ?? { recordId: record.id });
  };
  const sourceRevisionChanged = (source: Snapshot) => {
    const record = state.records.find(r => r.id === source.recordId);
    const currentRevision = source.material === 'summary' ? record?.summaryRevision : source.material === 'transcript' ? record?.transcriptRevision : undefined;
    return currentRevision !== undefined && currentRevision !== source.revision;
  };
  const renderSource = (turn: Turn, source: Snapshot, revisionOnly: boolean) => {
    const changed = sourceRevisionChanged(source);
    const label = source.material
      ? `Открыть ${source.material === 'summary' ? 'резюме' : 'транскрипцию'} записи «${source.title}»`
      : `Открыть запись «${source.title}», резюме по умолчанию`;
    return <VButton size="400" variant="link" startIcon={source.material === 'transcript' ? 'subject' : 'description'}
      className="answer-source-item" aria-label={`${label}${changed ? `, материал изменён, в ответе использована версия ${source.revision}` : ''}`}
      title={source.title} data-source-record-id={source.recordId} onClick={event => openSource(event, turn, source)}>
      <span className="answer-source-copy">
        {!revisionOnly && <span className="answer-source-title">{source.title}</span>}
        {changed && <Text as="span" token="desktop/caption/regular/400">Материал изменён · версия ответа {source.revision}</Text>}
      </span>
    </VButton>;
  };

  const unavailableMessage = embedded && invalid ? linkedRecord && !isOnServer(linkedRecord) ? 'Вопрос можно отправить после загрузки записи и появления текста.' : 'Для этой записи пока нет доступного текста.' : invalid && sourcesLocked ? `${invalid.replace(/\s*Измените (?:источники|выбор записей)\./, '')} Чтобы выбрать другие источники, начните новый диалог.` : invalid;
  return <div className={`assistant-layout${embedded ? ' assistant-layout--record' : ''}`} data-testid={embedded ? 'record-assistant' : 'assistant-page'}>
    {!embedded && !id && <section className="assistant-index" aria-label="История диалогов">
      <PanelHeader><PageHeader title="Ассистент" actions={<VButton size="500" variant="secondary" startIcon={<Icon name="plus" size={18}/>} onClick={startContextDialog}>Новый диалог</VButton>}/>
      <div className="assistant-index-search"><InputGroup><InputGroupAddon><Icon name="search" size={18}/></InputGroupAddon><InputGroupInput ref={dialogSearchRef} data-vini-input="true" showStartIcon={false} showEndIcon={false} aria-label="Поиск диалогов" placeholder="Найти диалог" value={query} onChange={e => setQuery(e.target.value)}/>{query && <InputGroupAddon align="inline-end"><InputGroupButton iconOnly aria-label="Очистить поиск диалогов" onClick={() => { setQuery(''); dialogSearchRef.current?.focus(); }}><Icon name="close" size={16}/></InputGroupButton></InputGroupAddon>}</InputGroup></div>
      </PanelHeader>
      {origin && <p className="assistant-origin-notice vini-text-desktop-caption-regular-400">Диалоги с источниками в этой области. Те же диалоги доступны в общей истории Ассистента.</p>}<div className="assistant-index-list">{matchingDialogs.map(d => {
        const last = d.turns.at(-1); const preview = last ? (last.status === 'ready' && turnAccessible(state,last) ? last.answer : last.question) : '';
        return <div className="assistant-index-row" key={d.id}><Item render={<button type="button"/>} className="assistant-index-open" onClick={() => openDialog(d.id)} aria-label={`Открыть диалог: ${dialogTitle(d)}`}><span className="assistant-index-icon"><Icon name="chat" size={24}/></span><ItemContent><ItemTitle>{dialogTitle(d)}</ItemTitle>{preview && <ItemDescription>{preview.replace(/[#*]/g,'')}</ItemDescription>}<small className="vini-text-desktop-caption-regular-400"><time dateTime={new Date(d.updatedAt).toISOString()}>{dayLabel(d.updatedAt)}</time> · {scopeLabel(state,d.scope)}{d.draft.trim() ? ' · Черновик' : ''}</small></ItemContent></Item><div className="assistant-index-actions"><DialogActions dialog={d} active={false}/></div></div>;
      })}{!dialogs.length && <Empty icon="chat" title="Пока нет диалогов" description="Начните разговор по вашим записям."/>}{Boolean(dialogs.length) && !matchingDialogs.length && <Empty icon="search" title="Диалоги не найдены" description="Измените поисковый запрос."/>}</div>
    </section>}
    <section hidden={!embedded && !id} className="conversation-panel" data-chat-state={dialog && (turnCount ? 'active' : 'opening')}
      aria-label={embedded ? `Ассистент по записи: ${linkedRecord?.title ?? "текущая запись"}` : "Диалог с Ассистентом"}>
      {!embedded && id && <div className="assistant-conversation-header">
        <DialogHistoryMenu dialog={dialog} dialogs={menuDialogs} onChoose={openDialog} onNew={startContextDialog} onAll={() => go({ page: 'assistant', listScope: null })}/>
        <div className="assistant-conversation-actions">{dialog && <>{['record','meeting'].includes(returnTarget().page) && <IconButton icon="file" label="Вернуться к записи" onClick={back}/>}<DialogActions dialog={dialog} active /></>}</div>
      </div>}
      {sourceMismatch && <div className="assistant-origin-notice vini-text-desktop-caption-regular-400" role="status">Источники ответа отличаются от исходного пространства или папки. Область поиска указана в поле вопроса.</div>}

      {!dialog ? <div className="conversation-no-selection"><Empty icon="chat" title={id ? 'Диалог недоступен' : 'Выберите диалог'} description={id ? 'Проверьте подключение к исходному серверу или начните новый разговор.' : 'Продолжите разговор из истории или начните новый.'}><Button icon="plus" onClick={startContextDialog}>Новый диалог</Button></Empty></div> : <>
        <ScrollArea className="conversation-scroll-area" viewportProps={{
          className: 'conversation-scroll',
          ref: conversation,
          role: 'region',
          'aria-label': 'Сообщения диалога',
          onScroll: ({ currentTarget, isTrusted }) => {
            if (!isTrusted) return;
            const { scrollTop, scrollHeight, clientHeight } = currentTarget;
            followReply.current = scrollHeight - scrollTop - clientHeight <= 8;
            saveDialogView(dialog.id, { scrollTop, anchorTurnId: undefined, anchorOffset: undefined, sourceRecordId: undefined });
          },
        }}><div className="conversation-inner" ref={conversationContent} role={dialog.turns.length ? 'list' : undefined} aria-label={dialog.turns.length ? 'История чата' : undefined}>
          {!dialog.turns.length && <div className="assistant-welcome">
            <Heading level={2} token="desktop/headline/regular/1000">Что нужно сделать?</Heading>
            <Text as="p" token="desktop/body/regular/500">{embedded ? 'Задайте вопрос по этой записи.' : 'Задайте вопрос по своим записям.'}</Text>
          </div>}
          {dialog.turns.map((turn, i) => {
            const sourcesAccessible = turn.snapshots.every(source => state.records.some(r => r.id === source.recordId && canRead(state, r)));
            const liveRetryUnavailable = Boolean(turn.apiAttempt && !liveReplies);
            const retryDisabled = offline || Boolean(pendingTurn) || !sourcesAccessible || liveRetryUnavailable;
            const citedSources = turn.status === 'ready' ? usedSources(turn) : [];
            const usesPinnedRecord = citedSources.length === 1 && citedSources[0].recordId === pinnedRecordId;
            const footerSources = usesPinnedRecord && !sourceRevisionChanged(citedSources[0]) ? [] : citedSources;
            return <MessageGroup className="assistant-turn" key={turn.id} data-turn-id={turn.id} role="listitem">
              <Message align="end" className="assistant-message" aria-label="Ваш вопрос" role="group" ref={i === dialog.turns.length - 1 ? latestQuestion : undefined}>
                <MessageContent>
                  {turn.question && <Bubble variant="tinted" align="end"><BubbleContent className="assistant-question-text" data-testid="question-bubble">{turn.question}</BubbleContent></Bubble>}
                  {Boolean(turn.attachments?.length) && <AttachmentGroup className="composer-sent-files" aria-label="Отправленные вложения">
                    {turn.attachments?.map(file => <Attachment key={file.id} size="xs">
                      <AttachmentMedia variant="icon"><Icon name="file" size={18} /></AttachmentMedia>
                      <AttachmentContent><AttachmentTitle title={file.name}>{file.name}</AttachmentTitle></AttachmentContent>
                    </Attachment>)}
                  </AttachmentGroup>}
                </MessageContent>
              </Message>
              <Message align="start" className="assistant-message" role="group" aria-label="Ответ Ассистента"><MessageContent className="answer-content">
                <MessageHeader><Icon name="sparkle" size={16} />{turn.apiAttempt ? liveModel : demoModelName}</MessageHeader>
                {!turnAccessible(state, turn) ? <Alert role="status"><Icon alert name="warning" size={19}/><AlertDescription>Источник недоступен. Ответ скрыт, пока доступ не восстановлен.</AlertDescription>{!embedded && <AlertAction><Button small variant="ghost" onClick={() => setSources(true)}>Посмотреть источники</Button></AlertAction>}</Alert> : <>
                  {turn.status === 'pending' && !turn.answer && <Marker role="status"><MarkerContent shimmer>Готовим ответ…</MarkerContent></Marker>}
                  {turn.status === 'ready' && <div className="answer-notices">{[...new Set(citedSources.map(s => s.notice).filter(Boolean))].map(n => <span key={n}>{n}</span>)}</div>}
                  {turn.answer && <Bubble variant="ghost" align="start"><BubbleContent data-testid="assistant-answer"><Markdown>{turn.answer}</Markdown></BubbleContent></Bubble>}
                  {(turn.status === 'stopped' || turn.status === 'error') && <Alert variant={turn.status === 'error' ? 'destructive' : 'default'} role={turn.status === 'error' ? 'alert' : 'status'}>
                    {turn.status === 'error' && <>
                      <span className="material-symbols-rounded" data-icon="alert" aria-hidden="true">error</span>
                      <AlertTitle>Ошибка запроса</AlertTitle>
                    </>}
                    <AlertDescription>
                      <p>{turn.status === 'stopped' ? 'Ответ остановлен. Вопрос и источники сохранены.' : sourcesLocked ? turn.error?.replace('Измените выбор записей.', 'Чтобы выбрать другие источники, начните новый диалог.') : turn.error}</p>
                      {retryDisabled && <p>{offline ? 'Подключитесь к сети, чтобы повторить запрос.' : !sourcesAccessible ? 'Один из исходных материалов недоступен.' : liveRetryUnavailable ? 'Включите режим API для повтора.' : 'Дождитесь текущего ответа.'}</p>}
                    </AlertDescription>
                    <AlertAction>
                      {turn.status === 'error' ? <VButton variant="primary" disabled={retryDisabled} onClick={() => {
                        retry(turn);
                        composer.current?.focus({ preventScroll: true });
                      }}>Повторить запрос</VButton> : <Button small variant="ghost" icon="rewind" disabled={retryDisabled} onClick={() => retry(turn)}>Повторить запрос</Button>}
                    </AlertAction>
                  </Alert>}
                  {(turn.status === 'ready' || (turn.status === 'stopped' && turn.answer)) && <AnswerFooter
                    sources={footerSources} restoreOpen={dialogView(dialog.id)?.anchorTurnId === turn.id}
                    renderSource={source => renderSource(turn, source, usesPinnedRecord)}>
                    <VButton size="400" variant="pseudo" startIcon="content_copy" aria-label="Копировать ответ" onClick={() => { void copy(turn.answer); }} />
                    {turn.status === 'ready' && <VButton size="400" variant="pseudo" startIcon="refresh" aria-label="Повторить ответ" disabled={retryDisabled}
                      onClick={() => retry(turn)} />}
                  </AnswerFooter>}
                </>}
              </MessageContent></Message>
            </MessageGroup>;
          })}
        </div></ScrollArea>
        <div className="composer-area">
          {origin && <div className="composer-context">
            <VButton size="400" variant="text" startIcon={<Icon name="arrowLeft" size={16} />} disabled={!originAvailable} onClick={() => go({ page: originSearch ? 'search' : 'library', scope: origin })}>К исходному списку</VButton>
          </div>}
          <div className="assistant-composer" onDragOver={event => {
            if (event.dataTransfer.types.includes('Files')) event.preventDefault();
          }} onDrop={event => {
            if (!event.dataTransfer.files.length) return;
            event.preventDefault();
            void addFiles(Array.from(event.dataTransfer.files));
          }}>
            <input ref={fileInput} type="file" accept=".txt,text/plain" multiple hidden onChange={event => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              void addFiles(files);
            }} />
            <PromptComposer
              ref={composer}
              label="Вопрос Ассистенту"
              placeholder="Запрос… /навыки, @записи"
              submitLabel="Отправить вопрос"
              value={dialog.draft}
              onValueChange={setDraft}
              onSubmit={send}
              submitDisabled={offline || readingFiles || Boolean(invalid) || draftTools.open || isAssistantPickerTrigger(dialog.draft)}
              stopAction={pendingTurn ? {
                label: 'Остановить ответ',
                onStop: () => {
                  stop(pendingTurn);
                  composer.current?.focus({ preventScroll: true });
                },
              } : undefined}
              voiceControls="separate"
              voiceAction={voiceAction}
              submitOnEnter
              allowEmptySubmit={hasAttachments}
              beforeInput={draftTools.suggestions}
              textareaProps={{
                ...draftTools.textareaProps,
                'aria-describedby': atDraftLimit ? `${composerHintId} ${draftCounterId}` : composerHintId,
                onPaste: event => {
                  const files = Array.from(event.clipboardData.files);
                  const pasted = event.clipboardData.getData('text/plain');
                  if (!files.length && pasted.length < 1000) return;
                  event.preventDefault();
                  void addFiles(files.length ? files : [new File([pasted], 'Вставленный текст.txt', { type: 'text/plain' })]);
                },
              }}
              attachments={hasAttachments && (
                <AttachmentGroup className="composer-attachments" aria-label="Вложения к вопросу">
                  {dialog.draftAttachments?.map(file => (
                    <Attachment key={file.id} size="xs">
                      <AttachmentMedia variant="icon"><Icon name="file" size={18} /></AttachmentMedia>
                      <AttachmentContent><AttachmentTitle title={file.name}>{file.name}</AttachmentTitle></AttachmentContent>
                      <AttachmentActions>
                        <AttachmentAction type="button" size="400" variant="text" aria-label={`Убрать вложение: ${file.name}`} startIcon={<Icon name="close" size={16} />} onClick={() => {
                          dispatch({ type: 'remove-assistant-attachment', id: dialog.id, attachmentId: file.id });
                          composer.current?.focus();
                        }} />
                      </AttachmentActions>
                    </Attachment>
                  ))}
                </AttachmentGroup>
              )}
              leadingActions={<VButton type="button" size="500" variant="pseudo" aria-label="Прикрепить текстовый файл"
                title="До трёх файлов TXT по 16 КБ" startIcon="add"
                disabled={readingFiles || (dialog.draftAttachments?.length ?? 0) >= maxAttachments}
                onClick={() => fileInput.current?.click()} />}
              parameters={<>
                <VButton ref={sourceTrigger} type="button" size="500" variant="pseudo" startIcon="layers" aria-haspopup="dialog"
                  aria-label={`Источники ответа: ${scopeLabel(state, dialog.scope)}`} title={scopeMaterials(state, dialog.scope)}
                  onClick={() => setSources(true)}>
                  <PromptComposerParameterLabel>{scopeLabel(state, dialog.scope)}</PromptComposerParameterLabel>
                </VButton>
                <Menu align="start" label="Навык Ассистента" trigger={
                  <VButton type="button" size="500" variant="pseudo" startIcon="dashboard_customize" aria-label={`Навык: ${skillLabel}`}>
                    <PromptComposerParameterLabel>{skillLabel}</PromptComposerParameterLabel>
                  </VButton>
                }>
                  <MenuItem checked={!dialog.skill} onSelect={() => setSkill()}>Без навыка</MenuItem>
                  {assistantSkills.map(skill => (
                    <MenuItem key={skill.id} checked={dialog.skill === skill.id} onSelect={() => setSkill(skill.id)}>{skill.label}</MenuItem>
                  ))}
                </Menu>
                <Menu align="start" label="Модель" trigger={<VButton ref={modelTrigger} type="button" size="500" variant="pseudo"
                  startIcon="auto_awesome" aria-label={`Модель: ${modelName}`}>
                  <PromptComposerParameterLabel>{modelName}</PromptComposerParameterLabel>
                </VButton>}>
                  <MenuItem checked onSelect={() => undefined}>{modelName}</MenuItem>
                  {assistantApi.canConnect && <MenuItem onSelect={() => setConnectModel(true)}>Подключить GPT-6.2 Sol</MenuItem>}
                </Menu>
              </>}
              trailingActions={atDraftLimit && <Text as="span" token="desktop/caption/regular/400" id={draftCounterId}>
                {dialog.draft.length} / {draftLimit}
              </Text>}
            />
            <span className="sr-only" id={composerHintId}>Enter отправляет запрос. Shift+Enter добавляет строку. Введите / для навыков или @ для записей.</span>
          </div>
          {(offline || unavailableMessage) && <div className="composer-hint vini-text-desktop-caption-regular-400"><span className="text-warning">{offline ? 'Нет сети. Введённый вопрос сохранён.' : unavailableMessage}</span></div>}
          {liveVoice.error && <Alert variant="destructive" role="alert"><AlertDescription>{liveVoice.error}</AlertDescription></Alert>}
          {assistantApiEnabled && dictation === 'review' && <Alert role="status"><AlertDescription>Расшифровка вместе с черновиком превышает {draftLimit} символов. Скопируйте нужный текст.</AlertDescription></Alert>}
        </div>
        {!turnCount && <div className="assistant-starters">
          <div className="suggested-questions" role="group" aria-label="Готовые запросы">
            {starterQuestions.map(prompt => <VButton key={prompt.text} variant="outline" startIcon={prompt.icon}
              disabled={Boolean(dictation)} onClick={() => {
                setDraft(prompt.text);
                composer.current?.focus();
              }}>{prompt.title}</VButton>)}
          </div>
        </div>}
      </>}
    </section>
    {connectModel && <AssistantAccess onClose={() => setConnectModel(false)} finalFocus={modelTrigger} />}
    {dialog && <SourcePicker dialog={dialog} open={sources} onClose={() => setSources(false)}
      onOpenPinnedRecord={pinnedRecord ? () => openPinnedRecord(pinnedRecord) : undefined} />}
    <Modal open={copyText !== null} onClose={() => setCopyText(null)} title="Скопируйте текст" description="Буфер обмена недоступен. Выделите текст и скопируйте его вручную."><Textarea aria-label="Текст для копирования" readOnly rows={10} value={copyText ?? ''} onFocus={e => e.target.select()} /><div className="modal-actions"><Button onClick={() => setCopyText(null)}>Готово</Button></div></Modal>
  </div>;
}
