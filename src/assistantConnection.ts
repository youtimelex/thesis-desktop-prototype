import { useEffect, useRef, useState } from 'react';
import config from './assistantApiConfig.json' with { type: 'json' };
import { compactPartSeconds } from './local-audio.ts';

export type AssistantConnection = {
  base: string;
  speakerDiarizationMaxBytes?: number;
  recorderRealtime?: boolean;
  recorderPartSeconds?: number;
};

type Availability =
  | { status: 'local' | 'disabled' | 'unavailable'; connection?: undefined }
  | { status: 'connected'; connection: AssistantConnection };

function supportedApiBase() {
  const api = '/api/thesis-assistant';
  if (location.origin === 'http://127.0.0.1:4192') return api;
  if (location.origin === config.publishedOrigin) return `https://thesis-desktop-demo.vercel.app${api}`;
}

export function apiBase() {
  if (new URLSearchParams(location.search).get('preview') === '1') return supportedApiBase();
}

export function assistantPreviewUrl() {
  // Never forward a local conversation, source selection or draft to the preview.
  if (supportedApiBase() && !apiBase()) return '/?preview=1#/assistant/dialog-draft';
}

export async function checkAssistantApi(signal: AbortSignal): Promise<Availability> {
  const base = apiBase();
  if (!base) return { status: 'local' };
  try {
    const response = await fetch(`${base}/status`, {
      credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
      return { status: 'unavailable' };
    }
    const status = await response.json();
    if (status.live === false || status.configured === false) return { status: 'disabled' };
    if (status.live !== true) return { status: 'unavailable' };
    const maxBytes = status.speakerDiarizationMaxBytes;
    return { status: 'connected', connection: {
      base, recorderRealtime: status.recorderRealtime === true,
      recorderPartSeconds: [80, compactPartSeconds].includes(status.recorderPartSeconds) ? status.recorderPartSeconds : undefined,
      speakerDiarizationMaxBytes: Number.isSafeInteger(maxBytes) && maxBytes > 0 ? maxBytes : undefined,
    } };
  } catch {
    return { status: 'unavailable' };
  }
}

export function useAssistantApi() {
  const [availability, setAvailability] = useState<Availability | { status: 'checking'; connection?: undefined }>(
    () => ({ status: apiBase() ? 'checking' : 'local' }),
  );
  const request = useRef<{ controller: AbortController; result: Promise<Availability> }>();
  const retry = () => {
    request.current?.controller.abort();
    setAvailability({ status: 'checking' });
    const controller = new AbortController();
    const result = checkAssistantApi(controller.signal);
    request.current = { controller, result };
    void result.then(next => { if (!controller.signal.aborted) setAvailability(next); });
  };
  useEffect(() => {
    if (!apiBase()) return;
    retry();
    return () => request.current?.controller.abort();
  }, []);

  // Finishing a short recording must use the same check as the live transcript.
  return { ...availability, retry, resolve: () => request.current?.result ?? availability };
}
