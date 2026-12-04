export function requestMicrophone() {
  return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
}

export function stopMicrophone(stream?: MediaStream) {
  stream?.getTracks().forEach(track => track.stop());
}

export function waveformLevel(rms: number) {
  const decibels = 20 * Math.log10(rms);
  return Math.max(0, Math.min(1, (decibels + 54) / 36));
}

export function microphoneError(cause: unknown) {
  const name = cause instanceof Error ? cause.name : '';
  return name === 'NotAllowedError' ? 'Доступ к микрофону отклонён. Разрешите его для этой страницы.'
    : name === 'NotFoundError' ? 'Микрофон не найден. Подключите его и попробуйте ещё раз.'
    : 'Не удалось включить микрофон. Проверьте, что он доступен.';
}
