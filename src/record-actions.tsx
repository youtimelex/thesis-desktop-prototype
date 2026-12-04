import { RecordExport } from './RecordExport.tsx';
import { Input, Textarea, Item, ItemMedia, ItemContent, ItemTitle, ItemActions } from '@vini-ds/ui';
import './record-destination.css';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { areaName, canManage, isActive, isCreatedWorkspace, isOnServer, isStale, materialAvailable, OPERATION_NAMES, versionNotice, workspaceList } from './model.ts';
import { useStore } from './store.tsx';
import { Button, Confirm, Field, Icon, IconButton, Menu, MenuItem, MenuLabel, MenuSeparator, Modal } from './ui.tsx';
import { alignSavedAudioWords } from './useAudioMaterials.ts';
import type { Operation, Recording } from './types.ts';

export function RecordMenu({ record, trigger, onDelete, onVideo }: { record: Recording; trigger?: ReactElement; onDelete?: () => void; onVideo?:()=>void }) {
  const { state, dispatch, removeAudioEntry, notify, assistantApi } = useStore();
  const [deleting, setDeleting] = useState(false);
  const [action, setAction] = useState<'rename' | 'folder' | 'area' | 'delete' | 'copy' | 'align' | Operation | null>(null);
  const [aligning, setAligning] = useState(false);
  const alignment = useRef<AbortController>();
  const [title, setTitle] = useState(record.title);
  const [destination, setDestination] = useState<string | null>(null);
  const [copyText, setCopyText] = useState('');
  const [exportMaterial,setExportMaterial]=useState<'summary'|'transcript'|null>(null);
  const offline = state.settings.network === 'offline';
  const manage = canManage(state, record);
  const operationDisabled = !manage || offline || isActive(record) || record.status !== 'ready';
  const close = () => { setAction(null); setDestination(null); };
  useEffect(() => () => alignment.current?.abort(), [record.id]);

  const canAlignWords = record.audioId && materialAvailable(record, 'transcript')
    && record.transcript.some(segment => !segment.words?.length);
  const alignWords = async () => {
    if (alignment.current || operationDisabled) return;
    const request = new AbortController();
    alignment.current = request;
    setAligning(true);
    try {
      const timings = await alignSavedAudioWords(record, request.signal, assistantApi.connection);
      if (request.signal.aborted) return;
      if (timings.length) {
        dispatch({ type: 'attach-transcript-word-timings', id: record.id, revision: record.transcriptRevision, timings });
        notify('Таймкоды слов обновлены');
      } else {
        notify('Таймкоды слов для этой транскрипции недоступны');
      }
      close();
    } catch {
      if (!request.signal.aborted) notify('Не удалось уточнить таймкоды. Попробуйте ещё раз.');
    } finally {
      if (alignment.current === request) {
        alignment.current = undefined;
        if (!request.signal.aborted) setAligning(false);
      }
    }
  };
  const copy = async () => {
    if (record.canExport === false || !materialAvailable(record, 'summary')) return;
    const text = [record.title, isStale(record) ? 'Резюме не обновлено после изменения транскрипции.' : versionNotice(record, 'summary'), record.summary].filter(Boolean).join('\n\n');
    try { await navigator.clipboard.writeText(text); notify('Итоги скопированы'); } catch { setCopyText(text); setAction('copy'); }
  };
  const isOperation = action === 'reprocess' || action === 'summary' || action === 'speakers';
  const description = action === 'reprocess' ? 'Заново распознать речь, разделить спикеров и подготовить резюме. Текущие материалы останутся доступны во время обработки.' : action === 'summary' ? 'Создать резюме по текущей транскрипции. Текст и спикеры не изменятся.' : record.audioId ? 'Отправим аудио в OpenAI, чтобы различить голоса. Текст, таймкоды слов и резюме сохранятся.' : 'Повторно определить спикеров записи. Транскрипция и резюме останутся доступны.';
  return <><Menu label="Действия с записью" trigger={trigger ?? <IconButton icon="more" label={`Действия: ${record.title}`} />}>
    {materialAvailable(record, 'summary') && <MenuItem icon="copy" disabled={record.canExport === false} onSelect={() => { void copy(); }}>Копировать итоги</MenuItem>}
    {materialAvailable(record,'summary')&&<MenuItem icon="download" disabled={record.canExport===false} onSelect={()=>setExportMaterial('summary')}>Экспорт резюме</MenuItem>}
    {materialAvailable(record,'transcript')&&<MenuItem icon="download" disabled={record.canExport===false} onSelect={()=>setExportMaterial('transcript')}>Экспорт транскрипции</MenuItem>}
    {record.source==='conference'&&onVideo&&<MenuItem icon="conference" onSelect={onVideo}>Видео</MenuItem>}
    {record.canManage === false && <MenuLabel>Доступ только для чтения</MenuLabel>}
    <MenuItem icon="edit" disabled={!manage} onSelect={() => { setTitle(record.title); setAction('rename'); }}>Переименовать</MenuItem>
    {isOnServer(record) && <><MenuItem icon="folder" disabled={!manage || offline} onSelect={() => setAction('folder')}>Переместить в папку</MenuItem><MenuItem icon="users" disabled={!manage || offline} onSelect={() => setAction('area')}>Изменить пространство</MenuItem></>}
    {(record.status === 'ready' || Boolean(record.operation)) && <>
      <MenuSeparator />
      {offline && <MenuLabel>Нет подключения к серверу</MenuLabel>}
      {isActive(record) && <MenuLabel>Обработка ещё идёт</MenuLabel>}
      {!record.audioId && <MenuItem icon="rewind" disabled={operationDisabled} onSelect={() => setAction('reprocess')}>Переобработать запись</MenuItem>}
      {canAlignWords && <MenuItem icon="clock" disabled={operationDisabled || aligning} onSelect={() => setAction('align')}>Уточнить таймкоды слов</MenuItem>}
      <MenuItem icon="sparkle" disabled={operationDisabled || !materialAvailable(record, 'transcript')} onSelect={() => setAction('summary')}>Пересоздать резюме</MenuItem>
      {(!record.audioId || assistantApi.connection?.speakerDiarizationMaxBytes) && <MenuItem icon="users" disabled={operationDisabled || aligning || !materialAvailable(record, 'transcript')} onSelect={() => setAction('speakers')}>Идентифицировать спикеров</MenuItem>}
    </>}
    <MenuSeparator /><MenuItem icon="delete" danger disabled={!manage} onSelect={() => setAction('delete')}>Удалить запись</MenuItem>
  </Menu>
    <Modal open={action === 'rename'} onClose={close} title="Переименовать запись" description="Название поможет найти встречу в библиотеке."><form onSubmit={e => { e.preventDefault(); if (!title.trim() || !manage) return; dispatch({ type: 'rename-record', id: record.id, title, now: Date.now() }); close(); notify('Название сохранено'); }}><Field label="Название"><Input data-vini-input="true" autoFocus aria-label="Новое название записи" value={title} onChange={e => setTitle(e.target.value)} maxLength={120} /></Field><div className="modal-actions"><Button variant="ghost" onClick={close}>Отмена</Button><Button variant="primary" type="submit" disabled={!title.trim() || !manage}>Сохранить</Button></div></form></Modal>
    <Modal open={action === 'folder'} onClose={close} title="Переместить в папку" description={`${areaName(record.areaId, state)} · пространство и доступ не изменятся.`}><p className="modal-record-title">{record.title}</p><div className="record-destination-list">{[{ id: null, name: record.areaId && record.areaId !== 'personal' ? 'В корне пространства' : 'Без папки' }, ...state.folders.filter(f => f.server === state.server?.address && f.areaId === record.areaId)].map(f => <Item key={f.id ?? 'root'} size="xs" render={<button type="button" disabled={!manage || offline} />} aria-label={record.folderId === f.id ? `${f.name}, текущая папка` : f.name} onClick={() => { dispatch({ type: 'move-folder', id: record.id, folderId: f.id }); close(); notify(f.id ? 'Запись перемещена в папку' : 'Запись перемещена в корень'); }}><ItemMedia><Icon name="folder" /></ItemMedia><ItemContent><ItemTitle>{f.name}</ItemTitle></ItemContent>{record.folderId === f.id && <ItemActions><Icon name="check" size={17} /></ItemActions>}</Item>)}</div></Modal>
    <Modal open={action === 'area'} onClose={close} title={destination ? 'Переместить запись?' : 'Изменить пространство'} description={destination ? 'Изменится доступ к записи. Копия не создаётся.' : 'Запись попадёт в корень выбранной области.'}>{destination ? <><div className="move-path"><span>{areaName(record.areaId, state)}</span><Icon name="arrowRight" size={17} /><strong>{areaName(destination, state)}</strong></div><p className="body-copy">{destination === 'personal' ? isCreatedWorkspace(state, record.areaId) ? 'Запись будет доступна только вам. Размещение в прежнем пространстве изменится.' : 'Запись будет доступна только вам. Участники прежнего пространства потеряют к ней доступ.' : isCreatedWorkspace(state, destination) ? `Запись попадёт в «${areaName(destination, state)}». Доступ определяется правами пространства.` : `Запись и материалы станут доступны участникам «${areaName(destination, state)}».${record.areaId !== 'personal' ? ' Доступ через прежнее пространство прекратится.' : ''}`}</p><p className="muted-copy">Аудио, тексты и история обработки сохранятся. Папка будет сброшена. Личные диалоги Ассистента не публикуются.</p><div className="modal-actions"><Button variant="ghost" onClick={() => setDestination(null)}>Назад</Button><Button variant="primary" disabled={!manage || offline} onClick={() => { dispatch({ type: 'move-area', id: record.id, areaId: destination, now: Date.now() }); close(); notify('Запись перемещена'); }}>Переместить запись</Button></div></> : <div className="record-destination-list">{[{ id: 'personal', name: 'Личное' }, ...workspaceList(state)].map(a => <Item key={a.id} size="xs" render={<button type="button" disabled={!manage || offline || a.id === record.areaId} />} aria-label={a.id === record.areaId ? `${a.name}, текущее пространство` : a.name} onClick={() => setDestination(a.id)}><ItemMedia><Icon name={a.id === 'personal' ? 'user' : 'sensorDoor'} /></ItemMedia><ItemContent><ItemTitle>{a.name}</ItemTitle></ItemContent><ItemActions><Icon name={a.id === record.areaId ? 'check' : 'right'} size={17} /></ItemActions></Item>)}</div>}</Modal>
    <Confirm open={action === 'delete'} onClose={() => { if (!deleting) close(); }} title="Удалить запись?"
      description={record.audioId ? 'Аудиозапись будет удалена из этого браузера.' : 'Запись и её материалы будут удалены без возможности восстановления. Участники пространства потеряют доступ к ним. Остальные записи и черновики останутся.'}
      target={record.title} danger confirm="Удалить запись" disabled={!manage || deleting} onConfirm={() => {
        if (deleting) return;
        setDeleting(true);
        void removeAudioEntry({ type: 'delete-record', id: record.id }).then(() => {
          close(); onDelete?.(); notify('Запись удалена');
        }).catch(() => notify('Не удалось удалить запись.')).finally(() => setDeleting(false));
      }} />
    <Confirm open={isOperation} onClose={close} title={isOperation ? `${OPERATION_NAMES[action]}?` : ''} description={description} target={record.title} confirm={isOperation ? OPERATION_NAMES[action] : 'Подтвердить'} disabled={operationDisabled} onConfirm={() => { if (isOperation) dispatch({ type: 'operation', id: record.id, operation: action }); close(); notify('Обработка началась'); }} />
    <Confirm open={action === 'align'} onClose={() => {
      alignment.current?.abort();
      alignment.current = undefined;
      setAligning(false);
      close();
    }} title="Уточнить таймкоды слов?"
      description="Аудио будет отправлено в OpenAI для определения времени слов. Текущий текст и резюме сохранятся."
      confirm={aligning ? 'Уточняем…' : 'Уточнить таймкоды'} disabled={operationDisabled || aligning}
      onConfirm={() => { void alignWords(); }} />
    <Modal open={action === 'copy'} onClose={close} title="Скопируйте итоги" description="Нет доступа к буферу обмена. Выделите текст и скопируйте его вручную."><Textarea aria-label="Итоги для копирования" readOnly value={copyText} rows={10} onFocus={e => e.target.select()} /><div className="modal-actions"><Button variant="primary" onClick={close}>Готово</Button></div></Modal>
    <RecordExport record={record} material={exportMaterial??'summary'} open={exportMaterial!==null} onClose={()=>setExportMaterial(null)}/>
  </>;
}
