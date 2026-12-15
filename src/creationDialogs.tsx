import { Alert, AlertDescription, FieldGroup, Input, type DialogPopupProps } from '@vini-ds/ui';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { areaAvailable, formatTime, normalizeMeetingUrl } from './model.ts';
import { useNav } from './navigation.tsx';
import { useStore } from './store.tsx';
import { AreaPicker, Button, Field, Icon, Modal, Select } from './ui.tsx';
import type { Recording } from './types.ts';
import './creation-fields.css';

export function ImportDialog({ open, onClose, initialArea }: { open: boolean; onClose: () => void; initialArea: string }) {
  const { state, dispatch, notify } = useStore();
  const [area, setArea] = useState(initialArea);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [duration, setDuration] = useState<number | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const readVersion = useRef(0);
  const fileErrorId = useId();
  useEffect(() => { if (open) { readVersion.current++; setArea(initialArea); setFile(null); setTitle(''); setError(''); setDuration(null); setReading(false); } }, [open, initialArea]);
  useEffect(() => {
    if (!file) return;
    let active = true;
    const version = readVersion.current;
    const url = URL.createObjectURL(file);
    const media = document.createElement(file.type.startsWith('video') ? 'video' : 'audio');
    setReading(true);
    const finish = (duration: number | null) => { if (!active || version !== readVersion.current) return; setDuration(duration); setReading(false); };
    const timeout = setTimeout(() => finish(null), 4000);
    media.preload = 'metadata'; media.onloadedmetadata = () => { clearTimeout(timeout); finish(Number.isFinite(media.duration) ? Math.round(media.duration) : null); }; media.onerror = () => { clearTimeout(timeout); finish(null); }; media.src = url;
    return () => { active = false; clearTimeout(timeout); media.removeAttribute('src'); media.load(); URL.revokeObjectURL(url); };
  }, [file]);
  const choose = (next?: File) => {
    if (!next) return;
    readVersion.current++;
    if (!/\.(mp3|m4a|wav|ogg|mp4|webm|aac|flac)$/i.test(next.name) || !next.size) {
      setFile(null); setTitle(''); setDuration(null); setReading(false);
      setError(!/\.(mp3|m4a|wav|ogg|mp4|webm|aac|flac)$/i.test(next.name) ? 'Выберите аудио- или видеофайл: MP3, M4A, WAV, OGG, AAC, FLAC, MP4 или WEBM.' : 'Файл пуст. Выберите другой файл.');
      return;
    }
    setError(''); setFile(next); setTitle(next.name.replace(/\.[^.]+$/, '')); setDuration(null);
  };
  const drop = (e: DragEvent) => { e.preventDefault(); setDragging(false); choose(e.dataTransfer.files[0]); };
  const submit = () => {
    if (reading || !file || !title.trim() || !state.server || !areaAvailable(state, area)) return;
    const record: Recording = { id: crypto.randomUUID(), title: title.trim(), source: 'file', areaId: area, server: state.server.address, folderId: null, createdAt: new Date().toISOString(), duration, status: 'demo-import', transcript: [], summary: '', transcriptRevision: 0, summaryRevision: 0, materials: { transcript: false, summary: false } };
    dispatch({ type: 'import', record }); onClose(); notify('Создана демо-карточка. Файл не загружен');
  };
  return <Modal open={open} onClose={onClose} title="Загрузить запись" description="Демонстрация импорта. В библиотеке появится карточка с названием и длительностью, если её удастся прочитать. Сам файл не сохраняется и не отправляется на распознавание." wide className="import-modal"><form onSubmit={e => { e.preventDefault(); submit(); }}>
    <FieldGroup className="creation-form-fields"><div className={`drop-zone${dragging ? ' is-dragging' : ''}${file ? ' has-file' : ''}`} onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
      <span className="drop-icon"><Icon name={file ? 'file' : 'cloudUpload'} size={32} weight="light" /></span><strong>{file ? file.name : 'Перетащите файл сюда'}</strong><p>{file ? <>{(file.size / 1024 / 1024).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} МБ{duration ? ` · ${formatTime(duration)}` : ''}</> : 'или выберите его на компьютере'}</p><Button small={Boolean(file)} variant={file ? 'ghost' : 'secondary'} icon={file ? undefined : 'upload'} aria-describedby={error ? fileErrorId : undefined} onClick={() => input.current?.click()}>{file ? 'Выбрать другой файл' : 'Выбрать файл'}</Button>{!file && <small>MP3, M4A, WAV, OGG, AAC, FLAC, MP4, WEBM</small>}
      <input ref={input} className="sr-only" type="file" tabIndex={-1} accept="audio/*,video/mp4,video/webm" aria-label="Аудио- или видеофайл" aria-invalid={Boolean(error)} aria-describedby={error ? fileErrorId : undefined} onChange={e => { const next = e.currentTarget.files?.[0]; choose(next); if (next) e.currentTarget.value = ''; }} />
    </div>{error && <p id={fileErrorId} className="field-error" role="alert">{error}</p>}
    {file && <Field label="Название записи"><Input data-vini-input="true" aria-label="Название записи" value={title} onChange={e => setTitle(e.target.value)} maxLength={120} /></Field>}
    <AreaPicker value={area} onChange={setArea} /></FieldGroup>
    <div className="modal-actions"><Button variant="ghost" onClick={onClose}>Отмена</Button><Button type="submit" variant="primary" icon="upload" disabled={!reading && (!file || !title.trim() || !areaAvailable(state, area))} state={reading ? 'progress' : undefined}>{reading ? 'Читаем файл…' : 'Создать демо-карточку'}</Button></div>
  </form></Modal>;
}

export function MeetingDialog({ open, onClose, initialArea, initialTitle = '', initialUrl = '', finalFocus }: { open: boolean; onClose: () => void; initialArea: string; initialTitle?: string; initialUrl?: string; finalFocus?: DialogPopupProps['finalFocus'] }) {
  const { state, dispatch, notify } = useStore(); const { go } = useNav();
  const [area, setArea] = useState(initialArea);
  const [url, setUrl] = useState(initialUrl); const [title, setTitle] = useState(''); const [name, setName] = useState(state.settings.agentName); const [custom, setCustom] = useState(false); const [error, setError] = useState('');
  const missingProfile = new URLSearchParams(location.search).get('bridge-profile') === 'missing';
  useEffect(() => { if (open) { setArea(initialArea); setUrl(initialUrl); setTitle(initialTitle); setError(''); setName(state.settings.agentName); setCustom(!['Тезис Агент', 'Агент admin'].includes(state.settings.agentName)); } }, [open, initialArea, initialTitle, initialUrl]);
  const existing = state.meetings.find(m => m.url === normalizeMeetingUrl(url) && m.server === state.server?.address && ['connecting', 'waiting', 'recording'].includes(m.stage));
  const submit = () => {
    const normalized = normalizeMeetingUrl(url);
    if (!normalized) { setError('Введите полную HTTPS-ссылку на встречу.'); return; }
    if (!name.trim() || name.trim().length > 60) { setError('Укажите имя агента: от 1 до 60 символов.'); return; }
    if (state.settings.network === 'offline' || missingProfile || !state.server || !areaAvailable(state, area)) return;
    if (existing) { onClose(); go({ page: 'meeting', id: existing.id }); return; }
    dispatch({ type: 'connect-meeting', meeting: { id: crypto.randomUUID(), url: normalized, title: title.trim() || 'Встреча по ссылке', agentName: name.trim(), areaId: area, server: state.server.address, stage: 'connecting', startedAt: Date.now(), pausedMs: 0, failOnce: new URLSearchParams(location.search).get('bridge-outcome') === 'error' } }); onClose(); notify('Демонстрация подключения агента');
  };
  return <Modal open={open} onClose={onClose} finalFocus={finalFocus} title="Записать встречу" description="Демонстрация: агент не подключается к встрече, запись имитируется." className="meeting-modal"><form onSubmit={e => { e.preventDefault(); submit(); }}>
    <FieldGroup className="creation-form-fields">{missingProfile && <Alert role="note" className="vini-inline-notice"><Icon alert name="warning" /><AlertDescription>Профиль агента не настроен. Подключение новых встреч недоступно.</AlertDescription></Alert>}
    <Field label="Ссылка на встречу" hint={initialUrl ? 'Демонстрационную ссылку можно заменить ссылкой из приглашения.' : 'Вставьте ссылку из приглашения.'} error={error}><Input data-vini-input="true" type="url" autoFocus aria-label="Ссылка на встречу" placeholder="https://meet.company.ru/room" value={url} onChange={e => { setUrl(e.target.value); setError(''); }} /></Field>
    {existing && <Alert role="note" className="vini-inline-notice"><AlertDescription>Для этой ссылки уже есть демонстрационное подключение. При продолжении оно откроется.</AlertDescription></Alert>}
    <Field label="Имя во встрече" hint="Имя для демонстрации. Реальные участники его не увидят."><Select label="Имя во встрече" value={custom ? 'custom' : name} options={[{ value: 'Тезис Агент', label: 'Тезис Агент' }, { value: 'Агент admin', label: 'Агент admin' }, { value: 'custom', label: 'Своё имя' }]} onChange={value => { setCustom(value === 'custom'); setName(value === 'custom' ? '' : value); }} /></Field>
    {custom && <Field label="Своё имя"><Input data-vini-input="true" aria-label="Своё имя" value={name} onChange={e => setName(e.target.value)} maxLength={60} /></Field>}
    <Field label="Название записи" optional><Input data-vini-input="true" aria-label="Название записи" placeholder="Например, проектный комитет" value={title} onChange={e => setTitle(e.target.value)} maxLength={120} /></Field>
    <AreaPicker value={area} onChange={setArea} /><p className="security-inline"><Icon name="info" size={16} />Предупредите участников о записи встречи.</p>
    {state.settings.network === 'offline' && <p className="field-error" role="status">Для подключения агента нужна сеть.</p>}</FieldGroup>
    <div className="modal-actions"><Button variant="ghost" onClick={onClose}>Отмена</Button><Button type="submit" variant="primary" icon="conference" disabled={missingProfile || state.settings.network === 'offline' || !url.trim() || !name.trim() || !areaAvailable(state, area)}>{existing ? 'Открыть подключение' : 'Имитировать подключение'}</Button></div>
  </form></Modal>;
}
