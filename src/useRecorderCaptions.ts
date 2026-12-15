import { useEffect, useState } from 'react';
import { captureSampleRate } from './local-audio.ts';
import type { CapturedBlock, RecorderAudio } from './useRecorderCapture.ts';

type Caption = { id: string; connection: number; text: string; complete: boolean };
type CaptionState = { start: number; lines: Caption[]; interruptedAt?: number };
type CaptionEvent = { type: 'ready' } | { type: 'unavailable' } | { type: 'rotate' }
  | { type: 'committed'; id: string }
  | { type: 'delta' | 'completed'; id: string; text: string };

export function useRecorderCaptions(audio: RecorderAudio | undefined, base?: string) {
  const [captions, setCaptions] = useState<CaptionState>();

  useEffect(() => {
    setCaptions(undefined);
    if (!base || !audio) return;
    const local = base.startsWith('/');
    const endpoint = new URL(local ? `${base}/recorder-realtime` : '/api/recorder-realtime', new URL(base, location.href));
    endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
    const queue: CapturedBlock[] = [];
    const sockets = new Set<WebSocket>();
    let bufferedBytes = 0;
    let start: number | undefined;
    let sentThrough = 0;
    let ready = false;
    let finishing = false;
    let cancelled = false;
    let connection = 0;
    let active: WebSocket | undefined;
    // A discarded mount (including StrictMode's setup/cleanup probe) must not
    // start a real session. Subscribe immediately and buffer PCM until ready.
    queueMicrotask(() => { if (!cancelled) active = connect(); });
    function fallback() {
      if (cancelled) return;
      cancelled = true;
      queue.length = 0;
      setCaptions(current => connection > 1 && current
        ? { ...current, interruptedAt: sentThrough }
        : undefined);
      for (const socket of sockets) socket.close();
    }
    function send(socket: WebSocket, block: CapturedBlock) {
      socket.send(block.pcm);
      sentThrough = block.start + block.pcm.byteLength / (captureSampleRate * 2);
    }
    const unsubscribe = audio.subscribe({
      append(block) {
        if (cancelled) return;
        start ??= block.start;
        if (ready && active?.readyState === WebSocket.OPEN) {
          if (active.bufferedAmount > 384_000) return fallback();
          send(active, block);
        } else {
          bufferedBytes += block.pcm.byteLength;
          if (bufferedBytes > 384_000) return fallback();
          queue.push(block);
        }
      },
      finish() {
        finishing = true;
        if (ready && active?.readyState === WebSocket.OPEN) active.send('finish');
      },
    });

    function connect(): WebSocket {
      const number = ++connection;
      const socket = new WebSocket(endpoint);
      sockets.add(socket);
      socket.onmessage = message => {
        if (cancelled) return;
        const event: CaptionEvent = JSON.parse(message.data);
        if (event.type === 'ready') {
          if (socket !== active) return;
          ready = true;
          for (const block of queue.splice(0)) send(socket, block);
          bufferedBytes = 0;
          if (finishing) socket.send('finish');
          return;
        }
        if (event.type === 'rotate') {
          if (socket !== active || finishing) return;
          socket.send('finish');
          ready = false;
          active = connect();
          return;
        }
        if (event.type === 'unavailable') {
          if (socket === active) fallback();
          return;
        }
        const firstSample = start;
        if (firstSample === undefined) return;
        const id = `${number}:${event.id}`;
        setCaptions(current => {
          const lines = [...(current?.lines ?? [])];
          const index = lines.findIndex(line => line.id === id);
          const line = lines[index] ? { ...lines[index] } : { id, connection: number, text: '', complete: false };
          if (line.complete) return current;
          if (event.type === 'completed') {
            line.text = event.text;
            line.complete = true;
          } else if (event.type === 'delta') {
            line.text += event.text;
          }
          if (index >= 0) lines[index] = line;
          else {
            // A final phrase may arrive from the draining socket after the new one starts.
            const nextConnection = lines.findIndex(item => item.connection > number);
            lines.splice(nextConnection < 0 ? lines.length : nextConnection, 0, line);
          }
          return { start: firstSample, lines };
        });
      };
      socket.onerror = () => { if (socket === active) fallback(); };
      socket.onclose = () => {
        sockets.delete(socket);
        if (socket === active && !finishing) fallback();
      };
      return socket;
    }
    return () => {
      cancelled = true;
      unsubscribe();
      for (const socket of sockets) socket.close();
    };
  }, [audio, base]);

  return captions;
}
