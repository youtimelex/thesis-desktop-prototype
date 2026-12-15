import type { MeetingBrief } from './assistantApi.ts';
import { preparationSources } from './assistantContext.ts';
import { SERVER } from './fixtures.ts';
import { scopeRecords, sourceSnapshot, STORAGE_KEY } from './model.ts';
import type { AppState, Snapshot } from './types.ts';

// The sample schedule has no relationship with the user's calendar. Bind it
// to the corresponding example records, never to an entire workspace.
const examplesByArea = new Map([
  ['project', ['project-committee', 'team-sync']],
  ['pilot', ['customer-interview', 'supplier-deadline']],
]);

export function demoMeetingSources(state: AppState, areaId: string, meetingTitle: string, startsAt: string, now = Date.now()) {
  const recordIds = examplesByArea.get(areaId);
  if (!recordIds || !state.authenticated || state.server?.address !== SERVER) return [];
  const cutoff = Math.min(now, Date.parse(startsAt));
  const sources = scopeRecords(state, { mode: 'explicit', areaId, recordIds })
    .filter(record => record.areaId === areaId && record.audioId === undefined && record.bridgeId === undefined &&
      Date.parse(record.createdAt) < cutoff && state.records.filter(other => other.id === record.id).length === 1)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .flatMap(record => {
      const snapshot = sourceSnapshot(record);
      return snapshot && !snapshot.notice ? [{ ...snapshot, createdAt: record.createdAt }] : [];
    });
  return preparationSources(sources, meetingTitle);
}

// Public previews share a daily allowance. Showing the example must never
// consume it, even when the Assistant is connected for explicit user actions.
export function canRequestDemoBrief({ origin, search }: Pick<Location, 'origin' | 'search'>) {
  return origin === 'http://127.0.0.1:4192' && new URLSearchParams(search).get('preview') === '1';
}

// The examples list checks as action items. Phrase them as open questions only
// when the underlying sentence is still present in the current material.
const followUps = [
  ['Проверить отправку при восстановлении связи и сохранность локальной записи.',
    'Сохраняется ли локальная запись и возобновляется ли отправка после восстановления связи?'],
  ['Проверить удаление локальной копии после подтверждения сервера.',
    'Удаляется ли локальная копия после подтверждения сервера?'],
  ['Для старта требуется подтверждение администратора.',
    'Подтвердил ли администратор запуск пилота?'],
] as const;

export function sampleMeetingBrief(sources: Snapshot[]): MeetingBrief {
  const result: MeetingBrief = { decisions: [], questions: [] };
  for (const { recordId, text } of sources) {
    let section = '';
    for (const line of text.split('\n')) {
      const content = line.trim().replace(/^([-*]|\d+\.)\s+/, '').replaceAll('**', '');
      if (!content) continue;
      if (content.startsWith('## ')) {
        section = content.slice(3).trim();
        continue;
      }
      const followUp = section === 'Следующие шаги' && followUps.find(([quote]) => content.endsWith(quote));
      if (followUp || content.endsWith('?') || /^Открыты(й вопрос|е вопросы)$/i.test(section)) {
        if (result.questions.length < 3) result.questions.push({ recordId, text: followUp ? followUp[1] : content });
      } else if (/^(Что решили|Договорённости|Решения)$/i.test(section) || /^Решили\s/i.test(content)) {
        if (result.decisions.length < 3) result.decisions.push({ recordId, text: content });
      }
    }
  }
  return result;
}

const examplesKey = STORAGE_KEY + ':demo-schedule';

export function scheduleExamplesEnabled(session = () => sessionStorage) {
  try { return session().getItem(examplesKey) !== 'off'; }
  catch { return true; }
}

export function rememberScheduleExamples(enabled: boolean, session = () => sessionStorage) {
  try { session().setItem(examplesKey, enabled ? 'on' : 'off'); }
  catch { /* The switch still works while the page is open. */ }
}
