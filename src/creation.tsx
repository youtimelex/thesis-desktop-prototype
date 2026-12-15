import { Alert, AlertDescription, Button as VButton, Card, CardContent, Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger, LiveWaveform, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@vini-ds/ui';
import { DropdownMenuRadioGroup, DropdownMenuRadioItem, Input } from '@vini-ds/ui';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { formatTime, workspaceList } from './model.ts';
import { useNav } from './navigation.tsx';
import { usePlayback } from './playback.tsx';
import { RecorderWaveform } from './RecorderWaveform.tsx';
import { RecorderTranscript } from './RecorderTranscript.tsx';
import { RecorderMicrophonePicker } from './RecorderMicrophonePicker.tsx';
import { useStore } from './store.tsx';
import { Button, Confirm, Empty, Menu } from './ui.tsx';
import './creation-fields.css';

export function RecorderPage({ id }: { id: string }) {
  const { state, dispatch } = useStore(); const { go, recorder } = useNav(); const { pause } = usePlayback();
  const [restart, setRestart] = useState(false);
  const titleId = useId();
  const folderHintId = useId();
  const dock = useRef<HTMLElement>(null);
  const draft = state.drafts.find(d => d.id === id);
  const hasDraft = Boolean(draft);
  useLayoutEffect(() => {
    const element = dock.current;
    const body = element?.parentElement;
    if (!element || !body) return;
    const resize = () => body.style.setProperty('--dictaphone-dock-height', `${element.offsetHeight}px`);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasDraft]);
  useEffect(() => { pause(); }, [id]);
  if (!draft) return <Empty title="Черновик недоступен" description="Возможно, запись уже отправлена или удалена."><Button onClick={() => go({ page: 'library', scope: { kind: 'all' } })}>К записям</Button></Empty>;
  const spaces = [{ id: 'personal', name: 'Личное' }, ...workspaceList(state).map(({ id, name }) => ({ id, name }))];
  const selectedSpace = draft.server === state.server?.address ? spaces.find(space => space.id === draft.areaId) : undefined;
  const areaReady = Boolean(selectedSpace);
  const folders = state.folders.filter(f => f.server === draft.server && f.areaId === draft.areaId);
  const selectedFolder = draft.folderId ? folders.find(f => f.id === draft.folderId) : undefined;
  const folderMissing = Boolean(draft.folderId && !selectedFolder);
  const rootLabel = draft.areaId === 'personal' ? 'Без папки' : 'В корне пространства';
  const folderName = folderMissing ? 'Папка недоступна' : selectedFolder?.name ?? rootLabel;
  const starting = recorder.capture?.phase === 'starting';
  const busy = starting || recorder.busy || recorder.capture?.phase === 'saving';
  const analyser = !draft.paused && (!busy || recorder.switchingMicrophone) ? recorder.capture?.analyser : undefined;
  const status = starting ? 'Подключаем микрофон…' : recorder.switchingMicrophone ? 'Переключаем микрофон…' : busy ? 'Сохраняем аудио…'
    : draft.paused ? draft.capture && !draft.seconds ? 'Микрофон выключен' : 'Запись на паузе' : 'Идёт запись';
  const pauseLabel = draft.paused ? draft.capture && !draft.seconds ? 'Включить микрофон' : 'Продолжить' : 'Пауза';
  const folderLabel = draft.capture ? 'Папка' : 'Папка после отправки';
  const spaceName = selectedSpace?.name ?? 'Пространство недоступно';
  const folderHint = !areaReady ? 'Выберите доступное пространство.' : folderMissing ? 'Выберите доступную папку или корень.' : undefined;
  const restartRecording = () => { recorder.restart(draft); setRestart(false); };
  return <div className="page-scroll"><div className="dictaphone-layout" data-testid="recorder-page">
    <h1 className="sr-only">Диктофон</h1>
    <header className="dictaphone-header">
      <div className="dictaphone-heading">
        <div className="dictaphone-title">
          <label className="sr-only" htmlFor={titleId}>Название записи</label>
          <Input id={titleId} size="700" endIcon="edit" data-vini-input="true"
            placeholder="Название записи" value={draft.title} maxLength={120}
            onChange={e => dispatch({ type: 'update-draft', id, patch: { title: e.target.value } })}
            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} />
        </div>
        <div className="dictaphone-destination">
          <Combobox items={spaces} value={selectedSpace ?? null} itemToStringLabel={space => space.name}
            itemToStringValue={space => space.id} isItemEqualToValue={(a, b) => a.id === b.id} onValueChange={space => {
              if (space && state.server && (space.id !== draft.areaId || !areaReady)) {
                dispatch({ type: 'update-draft', id, patch: { areaId: space.id, folderId: null, server: state.server.address } });
              }
            }}>
            <ComboboxTrigger render={<VButton variant="outline" size="500" startIcon="sensor_door"
              className="dictaphone-space-trigger" aria-label={`Пространство: ${spaceName}`}>
              {spaceName}
            </VButton>} />
            <ComboboxContent className="dictaphone-space-picker" aria-label="Выбрать пространство" align="start">
              <ComboboxInput aria-label="Поиск пространства" placeholder="Найти пространство" showTrigger={false} data-vini-input="true" />
              <ComboboxEmpty>Пространства не найдены</ComboboxEmpty>
              <ComboboxList>{(space: (typeof spaces)[number]) => <ComboboxItem key={space.id} value={space}>{space.name}</ComboboxItem>}</ComboboxList>
            </ComboboxContent>
          </Combobox>
          <Menu label={folderLabel} align="start" trigger={<VButton className="dictaphone-folder" variant="outline" size="500"
            startIcon="folder_open" disabled={!areaReady} aria-label={`${folderLabel}: ${folderName}`} title={folderName}
            aria-describedby={folderHint ? folderHintId : undefined}>
            {draft.folderId ? folderName : null}
          </VButton>}>
            <DropdownMenuRadioGroup value={folderMissing ? '__unavailable' : draft.folderId ?? 'root'} onValueChange={folderId => {
              dispatch({ type: 'update-draft', id, patch: { folderId: folderId === 'root' ? null : folderId } });
            }}>
              {folderMissing && <DropdownMenuRadioItem value="__unavailable" disabled>Папка недоступна</DropdownMenuRadioItem>}
              <DropdownMenuRadioItem value="root" closeOnClick>{rootLabel}</DropdownMenuRadioItem>
              {folders.map(folder => <DropdownMenuRadioItem key={folder.id} value={folder.id} closeOnClick>{folder.name}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </Menu>
        </div>
      </div>
      {!draft.capture && <p className="recorder-caption">Демонстрация · звук не записывается</p>}
      {folderHint && <p id={folderHintId} className="recorder-caption">{folderHint}</p>}
      {recorder.error && <Alert className="recorder-error" variant="destructive"><AlertDescription>{recorder.error}</AlertDescription></Alert>}
    </header>
    <div className="dictaphone-body">
      {draft.capture && <RecorderTranscript draft={draft} />}
      <footer ref={dock} className="dictaphone-footer" aria-label="Управление записью">
        <Card className="dictaphone-dock">
          <CardContent className="dictaphone-dock-content">
            <div className="dictaphone-monitor">
              <div className={`recording-status${draft.paused || busy ? ' is-paused' : ''}`} role="status"><i />{status}</div>
              <div className="recorder-signal recorder-microphone-signal">{draft.capture
                ? <RecorderWaveform key={id} analyser={analyser} empty={draft.seconds === 0} />
                : <LiveWaveform active={!draft.paused} level={0.55} size="sm" color="accent" />}</div>
              <div className="dictaphone-timer vini-text-desktop-body-regular-600" role="timer">{formatTime(draft.seconds)}</div>
            </div>
            <div className="dictaphone-actions">
              <div className="recorder-controls dictaphone-buttons">
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger render={<VButton type="button" className="recorder-control-round" variant="secondary" size="600"
                      aria-label="Заново" disabled={busy || (draft.capture && draft.paused && !draft.seconds)}
                      startIcon="replay" onClick={() => draft.seconds ? setRestart(true) : restartRecording()}/>} />
                    <TooltipContent>Заново</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger render={<VButton type="button" className="recorder-control-round" variant="secondary" size="600"
                      aria-label={pauseLabel} disabled={busy} startIcon={draft.paused ? 'play_arrow' : 'pause'}
                      onClick={() => recorder.toggle(draft)}/>} />
                    <TooltipContent>{pauseLabel}</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger render={<VButton type="button" className="recorder-control-round" variant="primary" color="error" size="600"
                      aria-label="Завершить" startIcon="stop" data-testid="finish-recording"
                      disabled={busy || (draft.capture && draft.paused && !draft.seconds)} onClick={() => recorder.finish(draft)}/>} />
                    <TooltipContent>Завершить</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
              {draft.capture && <RecorderMicrophonePicker key={id} deviceId={draft.microphoneId} savedLabel={draft.microphoneLabel} disabled={busy}
                activeLabel={draft.paused ? undefined : recorder.capture?.microphoneLabel}
                onSelect={(deviceId, label) => recorder.selectMicrophone(draft, deviceId, label)} />}
            </div>
          </CardContent>
        </Card>
      </footer>
    </div>
    <Confirm open={restart} onClose={() => setRestart(false)} title="Начать запись заново?" description={`Текущий фрагмент ${formatTime(draft.seconds)} будет удалён. Название и место отправки сохранятся. ${draft.paused ? 'Пока вы выбираете действие, запись остаётся на паузе.' : 'Пока вы выбираете действие, запись продолжается.'}`} target={draft.title} danger confirm="Начать заново" onConfirm={restartRecording} />
  </div></div>;
}
