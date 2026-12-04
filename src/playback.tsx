import { Button as VButton, Text as VText, Slider, Collapsible, CollapsibleTrigger, CollapsibleContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from '@vini-ds/ui';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type SetStateAction } from 'react';
import { formatTime } from './model.ts';
import { useNav } from './navigation.tsx';
import { useStore } from './store.tsx';
import { Icon, IconButton, Menu, MenuLabel } from './ui.tsx';
import { readLocalAudio } from './local-audio.ts';
import { WaveformSeekBar } from './WaveformSeekBar.tsx';
import type { Recording } from './types.ts';

type Session = { recordId: string | null; position: number; duration: number; rate: number; playing: boolean; seekRevision: number };
type RememberedPlayback = { position: number; rate: number };
type PlayerState = { session: Session; recordKey: string | null; remembered: Record<string, RememberedPlayback> };
type PendingSeek = { media: HTMLAudioElement; submitted: number; destination: number; submittedAt: number; observedPosition: number };
const emptySession = (): Session => ({ recordId: null, position: 0, duration: 0, playing: false, rate: 1, seekRevision: 0 });
const playbackKey = (record: Pick<Recording, 'id' | 'server'>) => JSON.stringify([record.server, record.id]);
type Playback = { videoRequest: {recordId:string; key:number} | null; showVideo:(recordId:string)=>void; session: Session; select: (r: Recording) => void; toggle: () => void; seek: (position: number, play?: boolean) => void; rate: (value: number) => void; pause: () => void; audioReady: boolean; audioError: string; peaks?: Float32Array; readMediaTime: () => number | undefined; mediaClock: MediaClock; scrub: ReturnType<typeof createScrubState> };
type AudioFile = { id: string; url?: string; error?: string; peaks?: Float32Array };
const Context = createContext<Playback | null>(null);
export function usePlayback() { const c = useContext(Context); if (!c) throw new Error('Playback provider is missing'); return c; }

function createMediaClock() {
  let position: number | undefined;
  const listeners = new Set<(position: number | undefined) => void>();
  return {
    getPosition: () => position,
    subscribe(listener: (position: number | undefined) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    publish(next: number | undefined) {
      if (next === position) return;
      position = next;
      listeners.forEach(listener => listener(next));
    },
  };
}
export type MediaClock = ReturnType<typeof createMediaClock>;

function createScrubState() {
  let preview: { recordId: string; position: number } | undefined;
  const listeners = new Set<() => void>();
  return {
    getPosition: (recordId: string | null) => preview?.recordId === recordId ? preview.position : undefined,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setPosition(recordId: string, position: number | undefined) {
      if (position === undefined ? preview?.recordId !== recordId : preview?.recordId === recordId && preview.position === position) return;
      preview = position === undefined ? undefined : { recordId, position };
      listeners.forEach(listener => listener());
    },
  };
}

export function PlaybackProvider({ children }: { children: ReactNode }) {
  const { state } = useStore();
  const [mediaClock] = useState(createMediaClock);
  const [scrub] = useState(createScrubState);
  const audioRef = useRef<HTMLAudioElement>(null);
  const pendingSeek = useRef<PendingSeek>();
  const readMediaTime = useCallback(() => {
    const media = audioRef.current;
    if (!media) return undefined;
    const position = media.currentTime;
    const pending = pendingSeek.current;
    if (pending?.media !== media) return position;
    if (pending.destination !== pending.submitted) return pending.destination;
    if (!media.seeking) return position;
    if (media.paused) return pending.observedPosition;

    // The clock can resume before the seeking flag clears. Reject samples that could still belong to the previous position.
    const elapsed = (performance.now() - pending.submittedAt) / 1000;
    const latestReachablePosition = pending.submitted + elapsed * media.playbackRate + 0.025;
    if (position >= pending.submitted && position <= latestReachablePosition) {
      pending.observedPosition = Math.max(pending.observedPosition, position);
    }
    return pending.observedPosition;
  }, []);
  const [audioFile, setAudioFile] = useState<AudioFile>();
  const [loadedAudio, setLoadedAudio] = useState<string>();
  const [videoRequest,setVideoRequest]=useState<{recordId:string;key:number}|null>(null);
  const [player, setPlayer] = useState<PlayerState>(() => ({ session: emptySession(), recordKey: null, remembered: {} }));
  const { session } = player;
  const audioId = state.authenticated
    ? state.records.find(record => record.id === session.recordId && record.server === state.server?.address)?.audioId
    : undefined;
  const audio = audioFile?.id === audioId ? audioFile : undefined;
  const audioReady = !audioId || Boolean(audio?.url && loadedAudio === audio.url);
  const playbackKeyRef = useRef(player.recordKey);
  playbackKeyRef.current = player.recordKey;
  const setSession = (action: SetStateAction<Session>) => setPlayer(current => {
    const updated = typeof action === 'function' ? action(current.session) : action;
    return updated === current.session ? current : { ...current, session: updated };
  });
  useLayoutEffect(() => {
    if (!session.playing || !audioId) return;
    let frame = requestAnimationFrame(sampleAudio);
    function sampleAudio() {
      if (scrub.getPosition(session.recordId) === undefined) mediaClock.publish(readMediaTime());
      frame = requestAnimationFrame(sampleAudio);
    }
    return () => cancelAnimationFrame(frame);
  }, [audioId, mediaClock, readMediaTime, scrub, session.playing, session.recordId]);
  useEffect(() => {
    if (!session.playing || audioId) return;
    const recordKey = player.recordKey;
    const timer = setInterval(() => setPlayer(current => {
      const s = current.session;
      if (!s.playing || current.recordKey !== recordKey) return current;
      const position = Math.min(s.duration, s.position + s.rate / 4);
      return { ...current, session: { ...s, position, playing: position < s.duration } };
    }), 250);
    return () => clearInterval(timer);
  }, [session.playing, player.recordKey, audioId]);
  useEffect(() => {
    if (!audioId) return;
    const controller = new AbortController();
    let url: string | undefined;
    void readLocalAudio(audioId).then(file => {
      if (controller.signal.aborted) return;
      if (!file) { setAudioFile({ id: audioId, error: 'Аудиофайл недоступен в этом браузере.' }); return; }
      const objectUrl = URL.createObjectURL(file.blob);
      url = objectUrl;
      setAudioFile({ id: audioId, url: objectUrl });
      void file.readPeaks(controller.signal).then(peaks => {
        if (controller.signal.aborted) return;
        setAudioFile(current => current?.url === objectUrl ? { ...current, peaks } : current);
      }).catch(() => undefined); // A waveform failure leaves playback available.
    }).catch(() => {
      if (!controller.signal.aborted) setAudioFile({ id: audioId, error: 'Не удалось открыть сохранённое аудио.' });
    });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [audioId]);
  useEffect(() => {
    const available = new Set(state.authenticated ? state.records.filter(r => r.server === state.server?.address).map(playbackKey) : []);
    setPlayer(current => {
      const remembered = Object.fromEntries(Object.entries(current.remembered).filter(([key]) => available.has(key)));
      const activeUnavailable = current.recordKey !== null && !available.has(current.recordKey);
      if (!activeUnavailable && Object.keys(remembered).length === Object.keys(current.remembered).length) return current;
      return { session: activeUnavailable ? emptySession() : current.session, recordKey: activeUnavailable ? null : current.recordKey, remembered };
    });
  }, [state.authenticated, state.server?.address, state.records]);
  const select = (record: Recording) => {
    const key = playbackKey(record);
    if (playbackKeyRef.current !== key) {
      pendingSeek.current = undefined;
      mediaClock.publish(undefined);
      audioRef.current?.pause();
      setAudioFile(undefined);
      setLoadedAudio(undefined);
    }
    setPlayer(current => {
      if (current.recordKey === key) return current;
      const remembered = { ...current.remembered };
      if (current.recordKey) remembered[current.recordKey] = { position: current.session.position, rate: current.session.rate };
      const saved = remembered[key];
      const duration = record.duration ?? 0;
      return { recordKey: key, remembered, session: { ...emptySession(), recordId: record.id, position: Math.min(duration, saved?.position ?? 0), duration, rate: saved?.rate ?? 1 } };
    });
  };
  const syncAudio = (element: HTMLAudioElement, event: 'update' | 'seeked' | 'seek-request' = 'update') => {
    if (audioRef.current !== element || playbackKeyRef.current !== player.recordKey) return;
    const pending = pendingSeek.current;
    if (pending?.media === element && event === 'seeked' && !element.seeking) {
      pendingSeek.current = undefined;
      if (pending.destination !== pending.submitted) moveAudioTo(element, pending.destination);
    }
    const position = readMediaTime() ?? element.currentTime;
    mediaClock.publish(position);
    const mediaDuration = element.duration;
    const playing = !element.paused && !element.ended;
    setSession(current => {
      const duration = Number.isFinite(mediaDuration) ? mediaDuration : current.duration;
      const seekRevision = event === 'seek-request' ? current.seekRevision + 1 : current.seekRevision;
      if (current.position === position && current.duration === duration && current.playing === playing && current.seekRevision === seekRevision) return current;
      return { ...current, position, duration, playing, seekRevision };
    });
  };
  const moveAudioTo = (element: HTMLAudioElement, position: number, replacePending = false) => {
    const pending = pendingSeek.current;
    // Paused seeks can be coalesced. During playback the native clock must follow the latest target.
    const queueWhilePaused = element.paused && !replacePending;
    if (pending?.media === element && queueWhilePaused) {
      pending.destination = position;
      return;
    }
    if (Math.abs(position - element.currentTime) < 0.001 && !element.seeking) {
      pendingSeek.current = undefined;
      return;
    }
    pendingSeek.current = { media: element, submitted: position, destination: position, submittedAt: performance.now(), observedPosition: position };
    element.currentTime = position;
  };
  const playAudio = (element: HTMLAudioElement) => {
    const pending = pendingSeek.current;
    // Apply the latest target before playback can start at an older submitted seek.
    if (pending?.media === element && pending.destination !== pending.submitted) {
      moveAudioTo(element, pending.destination, true);
    }
    if (audio?.error) setAudioFile({ ...audio, error: undefined });
    void element.play().catch(error => {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (audioRef.current === element && audio) {
        syncAudio(element);
        setAudioFile({ ...audio, error: 'Не удалось воспроизвести аудио.' });
      }
    });
  };
  const toggle = () => {
    if (!audioId) {
      setSession(s => s.duration ? { ...s, position: s.position >= s.duration ? 0 : s.position, playing: !s.playing } : s);
    } else if (audioReady && audioRef.current) {
      const element = audioRef.current;
      if (element.paused) {
        if (element.ended && (readMediaTime() ?? element.currentTime) >= element.duration) moveAudioTo(element, 0);
        playAudio(element);
      } else element.pause();
      syncAudio(element);
    }
  };
  const seek = (position: number, play?: boolean) => {
    const time = Math.min(session.duration, Math.max(0, position));
    if (!audioId) setSession(s => ({ ...s, position: time, playing: play ?? s.playing, seekRevision: s.seekRevision + 1 }));
    else if (audioReady && audioRef.current) {
      const element = audioRef.current;
      moveAudioTo(element, time);
      if (play === true) playAudio(element);
      else if (play === false) element.pause();
      syncAudio(element, 'seek-request');
    }
  };
  const rate = (rate: number) => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
    setSession(s => ({ ...s, rate }));
  };
  const pause = () => {
    audioRef.current?.pause();
    setSession(s => ({ ...s, playing: false }));
  };
  return <Context.Provider value={{ videoRequest, showVideo: recordId => setVideoRequest({ recordId, key: Date.now() }),
    session, select, toggle, seek, rate, pause, audioReady, audioError: audio?.error ?? '', peaks: audio?.peaks, readMediaTime, mediaClock, scrub }}>
    {children}
    {audio?.url && <audio key={audio.url} ref={audioRef} src={audio.url} preload="auto"
      onLoadedMetadata={event => {
        moveAudioTo(event.currentTarget, Math.min(session.position, event.currentTarget.duration));
        event.currentTarget.playbackRate = session.rate;
        setLoadedAudio(audio.url);
        syncAudio(event.currentTarget);
      }}
      onTimeUpdate={event => {
        // Keep playback running without refreshing the page under a captured pointer.
        if (scrub.getPosition(session.recordId) === undefined) syncAudio(event.currentTarget);
      }} onSeeked={event => syncAudio(event.currentTarget, 'seeked')}
      onPlay={event => syncAudio(event.currentTarget)}
      onPause={event => syncAudio(event.currentTarget)} onEnded={event => syncAudio(event.currentTarget)}
      onError={() => { pendingSeek.current = undefined; setLoadedAudio(undefined); setAudioFile({ ...audio, error: 'Не удалось воспроизвести аудио.' }); }}/>}
  </Context.Provider>;
}
export function Signal({ paused = false, progress, large = false }: { paused?: boolean; progress?: number; large?: boolean }) {
  const bars = large ? 74 : 100;
  return <div className={`signal${large ? ' signal--large' : ''}${paused ? ' is-paused' : ''}`} aria-hidden="true">
    {Array.from({ length: bars }, (_, i) => {
      const amplitude = Math.abs(Math.sin(i * 1.9) * Math.cos(i * .47));
      return <span key={i} style={{ '--bar-height': `${16 + amplitude * 84}%`, '--bar-delay': `${(i % 9) * -.19}s`,
        ...(progress !== undefined ? { backgroundColor: i < progress ? 'var(--acc-foreground-secondary)' : 'var(--main-border-strong)' } : {}) } as CSSProperties} />;
    })}
  </div>;
}
function SeekButton({ label, icon, disabled, onClick }: { label: string; icon: string; disabled: boolean; onClick: () => void }) {
  const button = <VButton size="500" variant="text" startIcon={<span className="material-symbols-rounded" aria-hidden="true">{icon}</span>} aria-label={label} onClick={onClick} disabled={disabled} {...(disabled ? { 'aria-hidden': true, tabIndex: -1, style: { pointerEvents: 'none' as const } } : {})} />;
  return <Tooltip>
    {disabled
      ? <TooltipTrigger render={triggerProps => <span {...triggerProps} role="button" aria-disabled="true" tabIndex={0} aria-label={label} style={{ display: 'inline-flex', flexShrink: 0 }}>{button}</span>} />
      : <TooltipTrigger render={button} />}
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}
export function PlayerDock({ record, mini = false }: { record: Recording; mini?: boolean }) {
  const dockRef = useRef<HTMLElement>(null);
  // Reserve the real dock height: responsive transport and mini metadata vary.
  useLayoutEffect(() => {
    const dock = dockRef.current; const shell = dock?.closest<HTMLElement>('.desktop-app.dashboard-shell');
    if (!dock || !shell) return;
    const previous = shell.style.getPropertyValue('--player-height');
    let lastHeight = 0;
    const measure = () => { const height = Math.ceil(dock.getBoundingClientRect().height); if (height > 0 && height !== lastHeight) { lastHeight = height; shell.style.setProperty('--player-height', `${height}px`); } };
    measure(); const observer = new ResizeObserver(measure); observer.observe(dock);
    return () => { observer.disconnect(); if (previous) shell.style.setProperty('--player-height', previous); else shell.style.removeProperty('--player-height'); };
  }, []);
  const { session, toggle, seek, rate, audioReady, audioError, peaks, readMediaTime, mediaClock, scrub } = usePlayback();
  const publishScrub = useCallback((position: number | undefined) => scrub.setPosition(record.id, position), [scrub, record.id]);
  const canPlay = audioReady && Boolean(session.duration);
  const waveformPeaks = canPlay && record.id === session.recordId && record.audioId && peaks?.length ? peaks : undefined;
  const { go } = useNav();
  return <><footer ref={dockRef} className={`player-dock${mini ? ' player-dock--mini' : ''}`} aria-label="Плеер записи" data-testid="player-dock">

    <div className="player-transport"><TooltipProvider>
      <SeekButton label="Назад на 30 секунд" icon="replay_30" disabled={!canPlay} onClick={() => seek(session.position - 30)} />
      <VButton className="player-play-toggle" size="500" variant="primary" color="main"
        startIcon={<Icon name={session.playing ? 'pause' : 'play'} weight="fill"/>}
        aria-label={session.playing ? 'Поставить на паузу' : 'Воспроизвести запись'} onClick={toggle} disabled={!canPlay} />
      <SeekButton label="Вперёд на 30 секунд" icon="forward_30" disabled={!canPlay} onClick={() => seek(session.position + 30)} />
    </TooltipProvider></div>
    <div className="player-center">{mini&&(<button className="player-identity" onClick={() => go({ page: 'record', id: record.id, section: 'summary' })}><span className="player-source"><Icon name={record.source === 'conference' ? 'conference' : 'waveform'} size={23} /></span><span><strong className="vini-text-desktop-caption-regular-400">{record.title}</strong><small className="vini-text-desktop-caption-regular-400">{record.source === 'conference' ? 'Видеозапись встречи' : 'Аудиозапись'}</small></span></button>)} {audioError && record.audioId ? <VText as="span" token="desktop/caption/regular/400" role="status">{audioError}</VText>
        : waveformPeaks ? <WaveformSeekBar key={record.id} peaks={waveformPeaks} duration={session.duration} position={session.position}
            playing={session.playing} readMediaTime={readMediaTime} mediaClock={mediaClock} onSeek={seek} onScrub={publishScrub} />
          : <div className="player-timeline"><span>{formatTime(session.position)}</span><div className="player-progress">
            <Slider min={0} max={session.duration || 1} step={0.1} value={[session.position]} disabled={!canPlay} aria-label="Позиция воспроизведения" getAriaValueText={() => `${formatTime(session.position)} из ${formatTime(session.duration)}`} onValueChange={value => seek(value[0])} />
          </div><span>{session.duration ? formatTime(session.duration) : '—:—'}</span></div>}</div>
    <div className="player-options"><Menu label="Скорость воспроизведения" trigger={<VButton size="400" variant="text" aria-label={`Скорость воспроизведения ${session.rate}×`} endIcon={<Icon name="down" size={12}/>}>{String(session.rate).replace('.', ',')}×</VButton>}><MenuLabel>Скорость</MenuLabel><DropdownMenuRadioGroup aria-label="Скорость воспроизведения" value={session.rate} onValueChange={(value: number) => rate(value)}>{[.75, 1, 1.25, 1.5, 2].map(value => <DropdownMenuRadioItem key={value} value={value} closeOnClick>{String(value).replace('.', ',')}×</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup></Menu>{record.source !== 'conference' && <Icon name="waveform" size={20} />}</div>
  </footer></>;
}
/** No meeting media source exists in the fixture: never substitute unrelated footage. */
export function RecordVideo({record,open,onOpenChange}:{record:Recording;open:boolean;onOpenChange:(open:boolean)=>void}) {
 const {session,toggle,seek}=usePlayback();
 if(record.source !== 'conference') return null;
 return <Collapsible className="record-video" open={open} onOpenChange={onOpenChange} aria-label="Видео записи">
 <CollapsibleTrigger render={<VButton size="400" variant="text" className="record-video-heading property-heading" endIcon={<Icon name={open?'up':'down'} size={14}/>} aria-label={open?'Свернуть видео':'Развернуть видео'}/>}><VText as="span" token="desktop/control/medium/400">Видео</VText></CollapsibleTrigger>
 <CollapsibleContent><div className="record-video-unavailable"><Icon name="conference" size={30}/><strong className="vini-text-desktop-caption-medium-400">Видеофайл не подключён</strong><span className="vini-text-desktop-caption-regular-400">Прототип · демонстрация управления без изображения и звука</span></div>
 <div className="record-video-controls"><VButton className="video-play-toggle" size="400" variant="secondary" startIcon={<Icon name={session.playing?'pause':'play'}/>} aria-label={session.playing?'Приостановить видео':'Запустить видео'} disabled={!session.duration} onClick={toggle}/><div className="video-progress-track"><Slider aria-label="Позиция видео" min={0} max={session.duration || 1} step={0.1} value={[session.position]} disabled={!session.duration} onValueChange={value=>seek(value[0])}/></div><span className="video-time vini-text-desktop-caption-regular-400" aria-label="Время видео">{formatTime(session.position)} / {formatTime(session.duration)}</span></div>
 </CollapsibleContent></Collapsible>;
}
