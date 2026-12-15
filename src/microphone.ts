export function requestMicrophone(deviceId?: string) {
  return navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
  });
}

export function stopMicrophone(stream?: MediaStream) {
  stream?.getTracks().forEach(track => track.stop());
}

export function microphoneName(label?: string) {
  return label?.trim().replace(/^(?:default|по умолчанию)\s+[-–—]\s+/iu, '') || undefined;
}

// VINi scrolling waveforms consume one sample per bar. Keep the same history
// as VINi's stream so a wide recorder or Assistant can fill its entire track.
export const waveformHistorySize = 512;

export function waveformLevel(rms: number) {
  const noiseFloorDb = -54;
  // Reserve the tallest bar for a full-scale signal so louder peaks stay distinct.
  const decibels = 20 * Math.log10(rms);
  return Math.max(0, Math.min(1, (decibels - noiseFloorDb) / -noiseFloorDb));
}

export function microphoneError(cause: unknown) {
  const name = cause instanceof Error ? cause.name : '';
  return name === 'NotAllowedError' ? 'Доступ к микрофону отклонён. Разрешите его для этой страницы.'
    : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'Микрофон не найден. Проверьте подключение или выберите другой.'
    : 'Не удалось включить микрофон. Проверьте, что он доступен.';
}
