import { RecordExport } from './RecordExport.tsx';
import './record-properties.css';
import './record-context-header.css';
import { Badge, ItemMedia, Card, CardContent, InputGroup, InputGroupInput, InputGroupAddon, InputGroupButton, Button as VButton, Text as VText, Skeleton, Loader, Alert, AlertDescription, AlertAction, Collapsible, CollapsibleTrigger, CollapsibleContent, TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from '@vini-ds/ui';
import { RecordBreadcrumbs, type RecordBreadcrumbLevel } from './RecordBreadcrumbs.tsx';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@vini-ds/ui';
import { Input, Textarea } from '@vini-ds/ui';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { areaAvailable, areaName, canEditTranscript, canRead, dateLabel, findTranscriptMatches, formatDuration, formatTime, isCreatedWorkspace, isOnServer, isStale, materialPresentation, pluralSpeakers, pluralUtterances, recordSpeakers, retryPresentation, segmentAtTime, SOURCE_NAMES, statusPresentation, transcriptEditReason, versionNotice, type TranscriptMatch } from './model.ts';
import { useNav } from './navigation.tsx';
import { RecordVideo, usePlayback, type MediaClock } from './playback.tsx';
import { RecordMenu } from './record-actions.tsx';
import { TranscriptText } from './TranscriptText.tsx';
import { useStore } from './store.tsx';
import { Avatar, Button, Empty, Icon, IconButton, KeyboardShortcut, shortcutKeys, shortcutDescription, Markdown, Modal, Select } from './ui.tsx';
import type { ListScope, Recording, RecordSection, Route, Segment } from './types.ts';

const RecordAssistant = lazy(() => import('./Assistant.tsx').then(m => ({ default: m.RecordAssistant })));

function transcriptCursorAt(segments: Segment[] | undefined, time: number) {
  // A media seek can truncate a fractional word boundary to the previous microsecond.
  const position = time + 0.000001;
  const segment = segments && segmentAtTime(segments, position);
  const word = segment?.words?.find(item => position >= item.start && position < item.end);
  return { segment, word };
}

const ignoreMediaUpdates = () => () => {};
function useTranscriptCursor(segments: Segment[] | undefined, time: number, followMedia: boolean, clock: MediaClock) {
  const readCursor = useMemo(() => {
    let previous: ReturnType<typeof transcriptCursorAt> | undefined;
    let previousTime: number | undefined;
    return () => {
      const position = followMedia ? clock.getPosition() ?? time : time;
      if (previous && position === previousTime) return previous;
      const cursor = transcriptCursorAt(segments, position);
      if (!previous || previous.segment !== cursor.segment || previous.word !== cursor.word) previous = cursor;
      previousTime = position;
      return previous;
    };
  }, [clock, followMedia, segments, time]);
  return useSyncExternalStore(followMedia ? clock.subscribe : ignoreMediaUpdates, readCursor);
}

export default function RecordPage({ id, section, propertiesOpen, onPropertiesChange }: { id: string; section: RecordSection; propertiesOpen?: boolean; onPropertiesChange?: (open: boolean) => void }) {
  const { state, dispatch, notify } = useStore(); const { route, go, openList, closeDetail, closeRecord, recordView, saveRecordView, returnTarget } = useNav();
  const playback = usePlayback();
  const [toolbarTarget, setToolbarTarget] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { setToolbarTarget(document.getElementById('focus-record-actions-slot')); }, []);
  const preview = new URLSearchParams(window.location.search).get('preview') === '1';
  const [localProperties, setLocalProperties] = useState(() => {if (window.innerWidth < 1000) return false; if (preview) return true; try{return localStorage.getItem('thesis-home-properties') !== 'closed';}catch{return true;}});
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1000);
  const [videoOpen,setVideoOpen] = useState(true);
  useEffect(()=>setVideoOpen(true),[id]);
  const propertiesTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => { const update = () => setNarrow(window.innerWidth < 1000); window.addEventListener('resize',update); return () => window.removeEventListener('resize',update); }, []);
  const propertiesVisible = propertiesOpen ?? localProperties;
  const setProperties = (open: boolean) => { if (onPropertiesChange) onPropertiesChange(open); else setLocalProperties(open); };
  function toggleProperties() {
    const next = !propertiesVisible;
    if (!preview && !narrow) try{localStorage.setItem('thesis-home-properties',next?'open':'closed');}catch{}
    setProperties(next);
  }

  useEffect(()=>{if(playback.videoRequest?.recordId !== id)return;setVideoOpen(true);setProperties(true);if (!narrow && !preview) try{localStorage.setItem('thesis-home-properties','open');}catch{}},[playback.videoRequest,id,narrow,preview]);
  const record = state.records.find(r => r.id === id);
  const initialView = useRef(recordView(id));
  const scroll = useRef<HTMLDivElement>(null); const positions = useRef({ ...initialView.current.positions, assistant: initialView.current.positions.assistant ?? 0 });
  const [query, setQuery] = useState(initialView.current.query); const [findOpen, setFindOpen] = useState(initialView.current.findOpen); const [matchIndex, setMatchIndex] = useState(initialView.current.matchIndex); const [speaker, setSpeaker] = useState(initialView.current.speaker);
  const [editing, setEditing] = useState<string | null>(initialView.current.edit?.segmentId ?? null); const [editText, setEditText] = useState(initialView.current.edit?.text ?? ''); const [improve, setImprove] = useState(false);
  const editOriginal = useRef(initialView.current.edit?.original ?? '');
  const [shareOpen, setShareOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false); const [exportMaterial,setExportMaterial] = useState<'summary'|'transcript'>('summary');
  const [copyFallback, setCopyFallback] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null); 
  const findPanelRef = useRef<HTMLDivElement>(null); const searchStartScroll = useRef<number | null>(initialView.current.searchStartScroll);
  const tabsRef = useRef<HTMLDivElement>(null);
  const highlightedSegmentRef = useRef<HTMLElement>(null);
  const lastTranscriptSeek = useRef(playback.session.seekRevision);
  const findKey = JSON.stringify([findOpen, query, speaker, matchIndex]); const previousFindKey = useRef(findKey);
  const segments = useMemo(() => (record?.transcript ?? []).filter(s => speaker === 'all' || s.speaker === speaker), [record?.transcript, speaker]);
  const matches = useMemo(() => findTranscriptMatches(segments, query), [segments, query]);
  const matchesBySegment = useMemo(() => {
    const grouped = new Map<string, TranscriptMatch[]>();
    for (const match of matches) {
      const group = grouped.get(match.segmentId);
      if (group) group.push(match);
      else grouped.set(match.segmentId, [match]);
    }
    return grouped;
  }, [matches]);
  const index = Math.min(matchIndex, Math.max(0, matches.length - 1)); const current = matches[index];
  const selectedTranscript = playback.session.recordId === id ? record?.transcript : undefined;
  const scrub = playback.scrub;
  const readScrubCursor = useMemo(() => {
    let previous: ReturnType<typeof transcriptCursorAt> | undefined;
    return () => {
      const position = section === 'transcript' ? scrub.getPosition(id) : undefined;
      if (position === undefined) { previous = undefined; return undefined; }
      const cursor = transcriptCursorAt(selectedTranscript, position);
      if (!previous || previous.segment !== cursor.segment || previous.word !== cursor.word) previous = cursor;
      return previous;
    };
  }, [id, scrub, section, selectedTranscript]);
  const scrubCursor = useSyncExternalStore(scrub.subscribe, readScrubCursor);
  const followMedia = Boolean(section === 'transcript' && selectedTranscript && record?.audioId && !scrubCursor && !query.trim());
  const playbackCursor = useTranscriptCursor(
    selectedTranscript, playback.session.position, followMedia, playback.mediaClock,
  );
  const previewing = Boolean(scrubCursor && !playback.session.playing && !query.trim());
  const displayCursor = previewing || playback.session.playing ? scrubCursor ?? playbackCursor : playbackCursor;
  const currentSegment = previewing ? playbackCursor.segment : displayCursor.segment;
  const displaySegment = displayCursor.segment;
  const visibleSegmentId = displaySegment && (speaker === 'all' || displaySegment.speaker === speaker)
    ? displaySegment.id : undefined;
  useLayoutEffect(() => { if (record) playback.select(record); }, [id]);
  useLayoutEffect(() => { if (scroll.current) scroll.current.scrollTop = positions.current[section]; }, [section]);
  useLayoutEffect(() => { saveRecordView(id, { positions: { ...positions.current }, findOpen, query, matchIndex, speaker, searchStartScroll: searchStartScroll.current }); }, [id, findOpen, query, matchIndex, speaker]);
  useLayoutEffect(() => { saveRecordView(id, { section, edit: editing ? { segmentId: editing, text: editText, original: editOriginal.current } : null }); }, [id, section, editing, editText]);
  useLayoutEffect(() => {
    if (previousFindKey.current === findKey) return;
    previousFindKey.current = findKey;
    if (!findOpen || !query || section !== 'transcript' || !current || !scroll.current) return;
    const element = scroll.current.querySelector<HTMLElement>('[data-current-match="true"]'); if (!element) return;
    const viewport = scroll.current.getBoundingClientRect(); const bounds = element.getBoundingClientRect();
    const panel = findPanelRef.current; const panelBottom = panel?.getBoundingClientRect().bottom ?? viewport.top;
    const readableTop = Math.max(viewport.top + (panel?.offsetHeight ?? 0), panelBottom) + 16;
    if (bounds.top < readableTop || bounds.bottom > viewport.bottom - 28) {
      const segment = element.closest<HTMLElement>('.transcript-segment');
      const contextTop = Math.max(segment?.getBoundingClientRect().top ?? bounds.top, bounds.top - 64);
      scroll.current.scrollTop += contextTop - (viewport.top + (panel?.offsetHeight ?? 0) + 16);
    }
  }, [findKey, current?.segmentId, current?.start, section]);
  useEffect(() => {
    const seeked = lastTranscriptSeek.current !== playback.session.seekRevision;
    lastTranscriptSeek.current = playback.session.seekRevision;
    const article = highlightedSegmentRef.current;
    const viewport = scroll.current;
    const followHighlight = previewing || (!scrubCursor && (playback.session.playing || seeked));
    if (!followHighlight || !article || !viewport || !visibleSegmentId || section !== 'transcript' || findOpen || editing) return;
    const frame = viewport.getBoundingClientRect();
    const readableTop = Math.max(frame.top, findPanelRef.current?.getBoundingClientRect().bottom ?? frame.top) + 8;
    const anchor = (article.querySelector('mark.is-current') ?? article.querySelector('header') ?? article).getBoundingClientRect();
    if (anchor.top < readableTop || Math.min(anchor.bottom, anchor.top + 24) > frame.bottom - 8) {
      viewport.scrollTop += anchor.top - readableTop;
    }
  }, [visibleSegmentId, section, playback.session.playing, playback.session.seekRevision, findOpen, editing, previewing, scrubCursor]);
  const openSearch = () => { if (!findOpen) searchStartScroll.current = scroll.current?.scrollTop ?? 0; setFindOpen(true); };
  const closeSearch = () => {
    setFindOpen(false); setQuery(''); setMatchIndex(0);
    const restore = searchStartScroll.current; searchStartScroll.current = null;
    requestAnimationFrame(() => { if (scroll.current && restore !== null) scroll.current.scrollTop = restore; searchRef.current?.focus({ preventScroll: true }); });
  };
  useEffect(() => { const handler = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && section === 'transcript') { e.preventDefault(); openSearch(); requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true })); } }; window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler); }, [section, findOpen]);
  if (!record || (isOnServer(record) && !canRead(state, record))) return <Empty title="Запись недоступна" description="Запись удалена или у вас больше нет к ней доступа. Проверьте подключение к серверу."><Button onClick={() => go({ page: 'library', scope: { kind: 'all' } })}>К записям</Button></Empty>;
  const status = statusPresentation(record, state.settings);
  const summaryView = materialPresentation(record, 'summary', state.settings); const transcriptView = materialPresentation(record, 'transcript', state.settings);
  const transcriptAvailable = transcriptView.available; const summaryAvailable = summaryView.available;
  const editable = canEditTranscript(state, record); const retry = retryPresentation(state, record);
  const folder = state.folders.find(f => f.id === record.folderId && f.server === record.server && f.areaId === record.areaId);
  const onServer = isOnServer(record);
  const placeName = record.areaId ? areaName(record.areaId, state) : 'Без пространства';
  const placeAvailable = Boolean(record.areaId && areaAvailable(state, record.areaId));
  const accessLabel = !onServer ? 'Пока доступно только вам' : record.areaId === 'personal' ? 'Доступно только вам' : isCreatedWorkspace(state, record.areaId) ? 'Доступ определяется правами пространства' : record.areaId ? 'Доступно участникам пространства' : 'Доступ по корпоративным правам';
  const speakers = recordSpeakers(record);
  const showSpeakers = !record.audioId || speakers.length > 0;
  const previous = returnTarget();
  // The collection is the record's source context, even after another record or a direct link.
  const origin: Route = previous.page === 'home' || previous.page === 'assistant' ? previous : route.page === 'record' || route.page === 'meeting' ? { page: route.listSearch ? 'search' : 'library', scope: route.listScope ?? { kind: 'all' } } : previous;
  const originIsPlacement = origin.page === 'library' && (origin.scope.kind === 'area' && origin.scope.areaId === record.areaId || origin.scope.kind === 'folder' && origin.scope.folderId === folder?.id);
  const returnToOrigin = () => {if(origin.page === 'library' || origin.page === 'search') go(origin); else closeDetail();};
  const folderTarget: ListScope | undefined = folder && record.server === state.server?.address ? {kind:'folder',areaId:record.areaId ?? 'legacy',folderId:folder.id} : undefined;
  const breadcrumbLevels: RecordBreadcrumbLevel[] = [];
  if (placeAvailable && record.server === state.server?.address) breadcrumbLevels.push({ label: placeName, title: `Пространство: ${placeName}`, currentOrigin: originIsPlacement && origin.page === 'library' && origin.scope.kind === 'area', onSelect: () => { if (originIsPlacement && origin.page === 'library' && origin.scope.kind === 'area') returnToOrigin(); else openList({kind:'area',areaId:record.areaId!}); } });
  if (folderTarget && folder) breadcrumbLevels.push({ label: folder.name, title: `Папка: ${folder.name}`, currentOrigin: originIsPlacement && origin.page === 'library' && origin.scope.kind === 'folder', onSelect: () => { if (originIsPlacement && origin.page === 'library' && origin.scope.kind === 'folder') returnToOrigin(); else openList(folderTarget); } });
  else if (record.folderId) breadcrumbLevels.push({ label: 'Папка недоступна', title: 'Папка недоступна' });
  const partial = transcriptAvailable && ['processing', 'processing-error'].includes(record.status) && record.processing?.phase === 'transcription' && !record.operation;
  const goSection = (next: RecordSection) => route.page === 'meeting' || route.page === 'record' ? go({ ...route, section: next }) : go({ page: 'record', id, section: next });
  const shareText = [record.title, isStale(record) ? 'Резюме не обновлено после изменения транскрипции.' : versionNotice(record, 'summary'), record.summary].filter(Boolean).join('\n\n');
  const copy = async () => {
    if (!summaryAvailable || record.canExport === false) return;
    try { await navigator.clipboard.writeText(shareText); notify('Итоги скопированы'); } catch { if(shareOpen) { notify('Выделите и скопируйте текст вручную: буфер обмена недоступен.'); } else setCopyFallback(shareText); }
  };
  const share = async () => {
    if (!summaryAvailable || record.canExport === false) return;
    // This prototype has no server-issued share link. Share the available text,
    // never the localhost address, which cannot grant access to the recording.
    if (typeof navigator.share !== 'function') { setShareOpen(true); return; }
    try { await navigator.share({ title: record.title, text: shareText }); }
    catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      setShareOpen(true);
    }
  };
  const searching = Boolean(query.trim());
  const seekDuration = record.id === playback.session.recordId && playback.audioReady ? playback.session.duration : 0;
  const seekFromTranscript = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-transcript-seek]') : null;
    if (!target) return;
    const selection = target.ownerDocument.getSelection();
    const paragraph = target.closest('p');
    if (event.detail > 0 && selection && !selection.isCollapsed && paragraph && selection.containsNode(paragraph, true)) return;
    playback.seek(Number(target.dataset.transcriptSeek));
  };
  const saveEdit = () => { if (!editable || !editing || !editText.trim()) return; dispatch({ type: 'edit-transcript', id, segmentId: editing, text: editText, now: Date.now() }); setEditing(null); notify('Правка сохранена. Резюме можно пересоздать в «Действиях».'); };
  const propertiesContent = <div className="record-properties-content">{record.source === "conference" && <Card size="sm" className="property-surface"><CardContent><RecordVideo record={record} open={videoOpen} onOpenChange={setVideoOpen}/></CardContent></Card>}{showSpeakers && <Card size="sm" className="property-surface"><CardContent><Collapsible defaultOpen><CollapsibleTrigger render={<VButton size="400" variant="text" className="property-heading" endIcon={<Icon name="down" size={14}/>} />}><VText as="span" token="desktop/control/medium/400">Участники</VText></CollapsibleTrigger><CollapsibleContent>{speakers.length ? <ul>{speakers.map(name=><li key={name}><Avatar name={name} size="small"/><span>{name}</span></li>)}</ul> : <p>Участники появятся после распознавания речи.</p>}</CollapsibleContent></Collapsible></CardContent></Card>}<Card size="sm" className="property-surface"><CardContent><RecordDetails record={record} speakers={speakers} showSpeakers={transcriptAvailable && showSpeakers} accessLabel={accessLabel}/></CardContent></Card></div>;
  const shareDisabled = !summaryAvailable || record.canExport === false;
  const shareButton = <VButton size="400" variant="text" startIcon={<Icon name="share" size={toolbarTarget ? 16 : undefined}/>} aria-label="Поделиться" onClick={()=>{void share();}} disabled={shareDisabled} style={shareDisabled ? {pointerEvents: "none"} : undefined}/>;
  const recordActions = <><RecordMenu record={record} onVideo={()=>playback.showVideo(record.id)} trigger={<IconButton small={Boolean(toolbarTarget)} icon="more" label="Действия" />} onDelete={() => closeRecord(id)} /><TooltipProvider><Tooltip>{shareDisabled ? <TooltipTrigger render={(triggerProps) => <span {...triggerProps} role="group" tabIndex={0} aria-disabled="true" aria-label="Поделиться" style={{display: "inline-flex"}}>{shareButton}</span>} /> : <TooltipTrigger render={shareButton} />}<TooltipContent>Поделиться</TooltipContent></Tooltip></TooltipProvider></>;
  return <Tabs className={`record-workspace linear-card${toolbarTarget ? ' has-window-actions' : ''}${propertiesVisible && !narrow ? " with-properties" : ""}`} value={section === "details" ? "summary" : section} onValueChange={value => {if(value === "summary" || value === "transcript" || value === "assistant") goSection(value);}}>
    {toolbarTarget ? createPortal(recordActions, toolbarTarget) : <div className="detail-toolbar record-context-header"><RecordBreadcrumbs title={record.title} levels={breadcrumbLevels} onAllRecords={() => openList({kind:'all'})}/><div className="detail-toolbar-actions">{recordActions}</div></div>}
      <div className="record-local-toolbar" ref={tabsRef}><TabsList variant="default" className="vini-material-tabs" aria-label="Материалы записи">{([
        { id: 'summary' as const, name: 'Обзор', icon: 'file' as const, label: summaryView.label, tone: summaryView.tone },
        { id: 'transcript' as const, name: 'Транскрипция', icon: 'waveform' as const, label: transcriptView.label, tone: transcriptView.tone },
        { id: 'assistant' as const, name: 'Ассистент', icon: 'chat' as const, label: 'По этой записи', tone: 'neutral' },


      ]).map(tab => <TabsTrigger key={tab.id} value={tab.id} aria-label={`${tab.name}: ${tab.label}`}><span>{tab.name}</span></TabsTrigger>)}</TabsList><div className="record-toolbar-actions"><div id="record-dialog-toolbar-slot"/><TooltipProvider><Tooltip><TooltipTrigger render={<VButton ref={propertiesTrigger} size="500" variant={propertiesVisible ? 'secondary' : 'text'} startIcon={propertiesVisible ? 'right_panel_close' : 'right_panel_open'} aria-label="Свойства записи" aria-pressed={propertiesVisible} aria-expanded={propertiesVisible} aria-controls="record-properties" onClick={toggleProperties} onKeyDown={event => { if (event.key === 'Escape' && propertiesVisible) { event.preventDefault(); event.stopPropagation(); setProperties(false); } }}/>} /><TooltipContent>{propertiesVisible ? 'Скрыть свойства записи' : 'Показать свойства записи'}</TooltipContent></Tooltip></TooltipProvider></div></div>
    <div className="page-scroll record-page" ref={scroll} onScroll={e => { positions.current[section] = e.currentTarget.scrollTop; saveRecordView(id, { positions: { ...positions.current } }); }} data-testid="record-page">
    <div className="page-inner record-inner">


      <div className="record-main">
        {section === 'summary' || section === 'details' ? <TabsContent value="summary" className="summary-card">      <header className="record-heading"><div>
        <div className="record-title-with-type"><div className="record-source-tile"><TooltipProvider><Tooltip><TooltipTrigger render={<ItemMedia variant="icon" className="record-source-frame" role="img" aria-label={SOURCE_NAMES[record.source]}/>}><Icon name={record.source === "file" ? "upload" : record.source === "microphone" ? "waveform" : "conference"}/></TooltipTrigger><TooltipContent>{SOURCE_NAMES[record.source]}</TooltipContent></Tooltip></TooltipProvider></div><div className="record-title-copy"><h1><TooltipProvider><Tooltip><TooltipTrigger render={<span/>}>{record.title}</TooltipTrigger><TooltipContent>{record.title}</TooltipContent></Tooltip></TooltipProvider></h1><div className="record-meta"><span>{dateLabel(record.createdAt)}</span><i /><span>{formatDuration(record.duration)}</span></div></div></div><RecordTags record={record} showCounts={transcriptAvailable}/>

        </div>
      </header><div className="section-heading"><h2>Резюме</h2>{summaryAvailable && <div className="record-material-actions"><IconButton icon="copy" label="Копировать итоги" disabled={record.canExport === false} onClick={() => { void copy(); }} /><IconButton icon="download" label="Экспорт резюме" onClick={()=>{setExportMaterial('summary');setExportOpen(true);}} disabled={!summaryAvailable || record.canExport === false}/></div>}</div>
          {section === 'summary' && retry && !summaryView.retry && <Alert role="status" variant={status.tone === 'danger' ? 'destructive' : 'default'}><Icon alert name={status.tone === 'danger' ? 'warning' : 'info'} size={16} /><AlertDescription>{status.label}</AlertDescription><AlertAction><RetryAction record={record} compact /></AlertAction></Alert>}
          {summaryView.notice && <Alert role="status" variant={summaryView.tone === "danger" ? "destructive" : "default"}><Icon alert name={summaryView.tone === 'danger' ? 'warning' : 'clock'} size={16} /><AlertDescription>{summaryView.notice}</AlertDescription>{summaryView.retry && <AlertAction><RetryAction record={record} compact /></AlertAction>}</Alert>}
          {isStale(record) && !record.operation && <Alert role="note"><Icon alert name="info" size={16}/><AlertDescription>Транскрипция изменена. Пересоздайте резюме в «Действиях».</AlertDescription></Alert>}
          {summaryAvailable ? <Markdown>{record.summary}</Markdown> : <PendingMaterial record={record} material="summary" />}
        </TabsContent> : section === 'transcript' ? <TabsContent value="transcript" className="transcript-card"><div className="transcript-sticky-header" ref={findPanelRef}><div className="section-heading"><h2>Транскрипция</h2>{transcriptAvailable&&showSpeakers&&<span className="transcript-speaker-count vini-text-desktop-caption-regular-400">{pluralSpeakers(speakers.length)}</span>}{transcriptAvailable && <div className="record-material-actions">
          <IconButton icon="download" label="Экспорт транскрипции" disabled={record.canExport===false} onClick={()=>{setExportMaterial('transcript');setExportOpen(true);}}/>
          <IconButton icon="improve" label="Улучшить текст" title={transcriptEditReason(state,record) ?? "Улучшить текст"} disabled={!editable} onClick={()=>setImprove(true)}/>
        </div>}</div>
          {transcriptView.notice && <Alert className="transcript-processing-alert" role="status" variant={transcriptView.tone === "danger" ? "destructive" : "default"}>{transcriptView.tone === 'accent' ? <span data-icon="alert" aria-hidden="true"><Loader size="20" aria-hidden="true"/></span> : <Icon alert name="warning" size={16}/>}<AlertDescription className="transcript-processing-description"><span>{transcriptView.notice}</span>{transcriptView.tone === 'accent' && record.processing?.progress !== undefined && <strong>{record.processing.progress}%</strong>}</AlertDescription>{transcriptView.retry && <AlertAction><RetryAction record={record} compact /></AlertAction>}</Alert>}
          {transcriptAvailable ? <><div className="transcript-find-panel" role="search" aria-label="Поиск в транскрипции"><div className="transcript-tools"><span className="sr-only" id="transcript-shortcut">{shortcutDescription('F')}</span><InputGroup className="transcript-search"><InputGroupAddon align="inline-start"><Icon name="search" size={18}/></InputGroupAddon><InputGroupInput data-vini-input="true" showStartIcon={false} showEndIcon={false} ref={searchRef} aria-keyshortcuts={shortcutKeys('F')} aria-describedby="transcript-shortcut" aria-label="Поиск в транскрипции" placeholder="Поиск в транскрипции" value={query} onFocus={openSearch} onChange={e=>{setQuery(e.target.value);setMatchIndex(0);setFindOpen(true);}} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();closeSearch();}if(e.key==='Enter'&&matches.length){e.preventDefault();setMatchIndex((index+(e.shiftKey?-1:1)+matches.length)%matches.length);}}}/><InputGroupAddon align="inline-end">{query ? <InputGroupButton iconOnly aria-label="Очистить поиск в транскрипции" onClick={()=>{setQuery('');setMatchIndex(0);searchRef.current?.focus();}}><Icon name="close" size={16}/></InputGroupButton> : <KeyboardShortcut letter="F"/>}</InputGroupAddon></InputGroup>{showSpeakers && <Select label="Спикер" value={speaker} options={[{ value: 'all', label: 'Все спикеры' }, ...speakers.map(name => ({ value: name, label: name }))]} onChange={value => { setSpeaker(value); setMatchIndex(0); }} />}
            {findOpen && <div className="find-navigation"><span className="vini-text-desktop-control-regular-400" role="status" aria-live="polite" aria-atomic="true" aria-label={query.trim() ? `${matches.length ? `Совпадение ${index + 1} из ${matches.length}` : 'Совпадений нет'}${partial ? ' по распознанной части' : ''}` : partial ? 'По распознанной части. Введите запрос' : 'Введите запрос'}>{query.trim() ? matches.length ? `${index + 1} из ${matches.length}` : 'Нет совпадений' : ''}{partial && <small>{query.trim() ? ' · по распознанной части' : 'По распознанной части'}</small>}</span><IconButton icon="up" label="Предыдущее совпадение" disabled={matches.length < 2} onPointerDown={e => e.preventDefault()} onClick={() => setMatchIndex((index - 1 + matches.length) % matches.length)} /><IconButton icon="down" label="Следующее совпадение" disabled={matches.length < 2} onPointerDown={e => e.preventDefault()} onClick={() => setMatchIndex((index + 1) % matches.length)} /></div>}
          </div></div>

          </> : null}</div>
          {transcriptAvailable ? <><div className="transcript-segments" onClick={seekFromTranscript}>{segments.map(segment => {
            const active = currentSegment?.id === segment.id;
            const playing = active && playback.session.playing;
            const showActiveTimecode = displaySegment?.id === segment.id && !query.trim();
            return <article key={segment.id} ref={visibleSegmentId === segment.id ? highlightedSegmentRef : undefined} aria-current={active ? 'true' : undefined} className={`transcript-segment${active ? ' is-active' : ''}`} data-testid={`segment-${segment.id}`}>
              <header><VButton size="400" variant={playing ? 'primary' : 'secondary'} color={playing ? 'accent' : 'main'} aria-label={active ? playing ? 'Приостановить реплику' : 'Продолжить реплику' : `Воспроизвести с ${formatTime(segment.start)}`} startIcon={<Icon name={playing ? 'pause' : 'play'} weight="fill" size={14} />} onClick={() => active ? playback.toggle() : playback.seek(segment.start, true)} />
                <strong className="vini-text-desktop-caption-medium-400">{segment.speaker}</strong>
                <VButton size="400" variant={showActiveTimecode ? 'secondary' : 'text'} color={showActiveTimecode ? 'accent' : 'main'} onClick={() => playback.seek(segment.start, true)}>{formatTime(segment.start)}</VButton>
                {active && <VText as="span" token="desktop/control/regular/400" className="segment-playing-label">{playing ? 'Воспроизводится' : 'На паузе'}</VText>}
                <IconButton icon="edit" label={`Редактировать реплику ${formatTime(segment.start)}`} className="segment-edit" disabled={!editable || Boolean(editing && editing !== segment.id)} onClick={() => { if (editing === segment.id) return; editOriginal.current = segment.text; setEditing(segment.id); setEditText(segment.text); }} /></header>
              {editing === segment.id ? <div className="segment-editor"><Textarea autoFocus aria-label="Текст реплики" rows={4} value={editText} onChange={e => setEditText(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setEditing(null); if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') saveEdit(); }} /><div><Button small variant="ghost" onClick={() => setEditing(null)}>Отмена</Button><Button small variant="primary" disabled={!editable || !editText.trim()} onClick={saveEdit}>Сохранить</Button></div></div> : <TranscriptText
                segment={segment}
                word={!searching && displaySegment?.id === segment.id ? displayCursor.word : undefined}
                matches={matchesBySegment.get(segment.id)}
                currentMatch={current?.segmentId === segment.id ? current : undefined}
                seekDuration={seekDuration}
              />}
            </article>; })}</div>
          </> : <PendingMaterial record={record} material="transcript" />}
        </TabsContent> : section === 'assistant' ? <TabsContent value="assistant" className="record-chat-card"><Suspense fallback={<div className="record-chat-placeholder" role="status">Загружаем диалог…</div>}><RecordAssistant recordId={id} /></Suspense></TabsContent> : null}
      </div>
    </div>
    </div>
    {propertiesVisible && <aside tabIndex={0} id="record-properties" className={`record-properties${narrow ? ' record-properties--overlay' : ''}`} aria-label="Свойства записи" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setProperties(false); propertiesTrigger.current?.focus({ preventScroll: true }); } }}>{narrow && <header><h2>Свойства записи</h2><IconButton icon="close" label="Закрыть свойства записи" onClick={() => { setProperties(false); propertiesTrigger.current?.focus({ preventScroll: true }); }}/></header>}{propertiesContent}</aside>}
    <RecordExport record={record} material={exportMaterial} open={exportOpen} onClose={()=>setExportOpen(false)}/>
    <Modal open={shareOpen} onClose={()=>setShareOpen(false)} title="Поделиться резюме" description="Системная передача недоступна. Скопируйте резюме; ссылка на запись пока недоступна."><Textarea readOnly rows={8} aria-label="Резюме для передачи" value={shareText} onFocus={e=>e.target.select()}/><div className="modal-actions"><Button variant="ghost" onClick={()=>setShareOpen(false)}>Закрыть</Button><Button icon="copy" disabled={record.canExport === false || !summaryAvailable} onClick={()=>{void copy();}}>Копировать итоги</Button></div></Modal>
    <Modal open={improve} onClose={() => setImprove(false)} title="Улучшить текст" description="Привести пробелы и пунктуацию реплик к единому оформлению. Имена спикеров и таймкоды не изменятся."><p className="muted-copy">Резюме потребуется пересоздать, если текст изменится.</p><div className="modal-actions"><Button variant="ghost" onClick={() => setImprove(false)}>Отмена</Button><Button variant="primary" disabled={!editable} onClick={() => { let count = 0; for (const s of record.transcript) { const text = s.text.trim().replace(/\s+/g, ' ').replace(/\s+([,.;!?])/g, '$1'); if (text !== s.text) { count++; dispatch({ type: 'edit-transcript', id, segmentId: s.id, text, now: Date.now() }); } } setImprove(false); notify(count ? 'Оформление текста обновлено' : 'Текст уже оформлен'); }}>Применить</Button></div></Modal>
    <Modal open={copyFallback !== null} onClose={() => setCopyFallback(null)} title="Скопируйте итоги" description="Буфер обмена недоступен. Выделите и скопируйте текст вручную."><Textarea readOnly rows={10} aria-label="Итоги для копирования" value={copyFallback ?? ''} onFocus={e => e.target.select()} /><div className="modal-actions"><Button onClick={() => setCopyFallback(null)}>Готово</Button></div></Modal>
  </Tabs>;
}

function RetryAction({ record, compact = false }: { record: Recording; compact?: boolean }) {
  const { state, dispatch } = useStore();
  const retry = retryPresentation(state, record);
  if (!retry) return null;
  return <div className={`recovery-action${compact ? ' recovery-action--compact' : ''}`}>
    <Button variant={compact ? 'ghost' : 'secondary'} icon="rewind" disabled={Boolean(retry.reason)} aria-describedby={retry.reason ? `${record.id}-retry-reason` : undefined} onClick={() => dispatch({ type: 'retry-record', id: record.id })}>{retry.label}</Button>
    {retry.reason && <small id={`${record.id}-retry-reason`}>{retry.reason}</small>}
  </div>;
}
function PendingMaterial({ record, material }: { record: Recording; material: 'summary' | 'transcript' }) {
  const { state } = useStore();
  const view = materialPresentation(record, material, state.settings);
  return <div className={`pending-material pending-material--${view.tone}`}>
    <span className="pending-icon"><Icon name={view.tone === 'danger' ? 'warning' : record.noSpeech ? 'waveform' : view.tone === 'warning' ? 'clock' : 'file'} size={30} weight="light" /></span>
    <h3>{view.title}</h3><p>{view.description}</p>
    {view.retry ? <RetryAction record={record} /> : view.pending ? <div className="vini-material-skeleton" aria-hidden="true"><Skeleton/><Skeleton/><Skeleton/></div> : null}
  </div>;
}
function RecordDetails({ record, speakers, showSpeakers, accessLabel }: { record: Recording; speakers: string[]; showSpeakers: boolean; accessLabel: string }) {
  const facts = [['Источник', record.bridgeId ? 'Агент встречи' : SOURCE_NAMES[record.source]], ['Тип', record.status === 'demo-import' ? 'Демонстрация импорта' : record.source === 'conference' ? 'Видеоконференция' : 'Аудиозапись'], ['Длительность', formatDuration(record.duration)], ['Добавлено', dateLabel(record.createdAt)], ['Обновлено', dateLabel(record.updatedAt ?? record.createdAt)], ['Хранение', record.status === 'demo-import' ? 'Только сведения о файле' : isOnServer(record) ? 'На сервере' : record.audioId ? 'В этом браузере' : 'На устройстве · не отправлено'], ['Доступ', accessLabel], ...(record.status === 'demo-import' ? [] : [['Сервер', record.server]]), ...(isOnServer(record) ? [['ID записи', record.id]] : []), ['Изменение и удаление', record.canManage === false ? 'Недоступны для вашей роли' : 'Доступны для вашей роли']];
  return <article className="details-card" aria-label="Сведения о записи"><Collapsible defaultOpen><CollapsibleTrigger render={<VButton size="400" variant="text" className="property-heading" endIcon={<Icon name="down" size={14}/>} />}><VText as="span" token="desktop/control/medium/400">Сведения о записи</VText></CollapsibleTrigger><CollapsibleContent><dl className="record-facts">{facts.map(([label, value]) => <div key={label}><dt className="vini-text-desktop-body-regular-400">{label}</dt><dd className="vini-text-desktop-body-regular-400">{value}</dd></div>)}</dl></CollapsibleContent></Collapsible></article>;
}

function RecordTags({record,showCounts}:{record:Recording;showCounts:boolean}) {
 const speakers = recordSpeakers(record);
 return <div className="record-parameter-tags" aria-label="Параметры записи"><Badge variant="secondary" color="main">{SOURCE_NAMES[record.source]}</Badge>{showCounts&&<><Badge variant="secondary" color="main">{record.audioId && !speakers.length ? 'Фрагментов' : 'Реплик'}: {record.transcript.length}</Badge>{(!record.audioId || speakers.length > 0) && <Badge variant="secondary" color="main">Спикеров: {speakers.length}</Badge>}</>}</div>;
}
