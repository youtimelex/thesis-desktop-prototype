import type { AssistantDialog, Snapshot, Turn } from './types.ts';
import config from './assistantApiConfig.json' with { type: 'json' };

export const assistantSourceBudget = config.sourceBudget;
const automaticSourceLimit = 12;
const commonWords = new Set(['какие', 'какой', 'какая', 'каких', 'какую', 'когда', 'сколько', 'запись', 'записям', 'записях']);

function searchTerms(text: string) {
  const words = text.toLocaleLowerCase('ru-RU').match(/[\p{L}\d]{3,}/gu) ?? [];
  return [...new Set(words.filter(word => !commonWords.has(word)).map(word => word.length >= 6 ? word.slice(0, -2) : word))];
}

function matchCount(text: string, terms: string[]) {
  const lower = text.toLocaleLowerCase('ru-RU');
  return terms.filter(term => lower.includes(term)).length;
}

function excerpt(text: string, limit: number, terms: string[]) {
  if (text.length <= limit) return text;
  const passages = text.match(/[\s\S]{1,1600}(?:\s|$)|[\s\S]{1,1600}/gu) ?? [];
  const ranked = passages.map((passage, index) => ({ passage, index, score: matchCount(passage, terms) }))
    .sort((a, b) => b.score - a.score);
  const chosen = [];
  let remaining = limit;
  for (const { passage, index } of ranked) {
    if (remaining <= 0) break;
    chosen.push({ index, text: passage.slice(0, remaining) });
    remaining -= passage.length + 2;
  }
  return chosen.sort((a, b) => a.index - b.index).map(item => item.text).join('\n\n');
}

function sameSources(left: Snapshot[], right: Snapshot[]) {
  return left.length === right.length && left.every((source, index) => {
    const other = right[index];
    return source.recordId === other.recordId && source.material === other.material && source.revision === other.revision;
  });
}

export function assistantRequest(dialog: AssistantDialog, turn: Turn) {
  const preceding = dialog.turns.slice(0, dialog.turns.indexOf(turn))
    .filter(previous => sameSources(turn.snapshots, previous.snapshots));
  const history = preceding.filter(previous => previous.status === 'ready' && previous.apiAttempt && previous.answer.trim())
    .slice(-3).map(({ question, answer }) => ({ question, answer: answer.slice(0, 12_000) }));
  const terms = searchTerms(turn.question);
  if (!terms.length) terms.push(...searchTerms(preceding.at(-1)?.question ?? ''));
  const sources = selectSources(turn.snapshots, terms, dialog.scope.mode === 'auto');
  return { sources, history, question: turn.question, skill: turn.skill, attachments: turn.attachments ?? [] };
}

function selectSources<T extends Snapshot>(candidates: T[], terms: string[], automatic: boolean) {
  let sources = candidates;
  if (automatic && sources.length > automaticSourceLimit) {
    sources = sources.map(source => ({ source, score: 3 * matchCount(source.title, terms) + matchCount(source.text, terms) }))
      .sort((a, b) => b.score - a.score).slice(0, automaticSourceLimit).map(item => item.source);
  }
  if (sources.reduce((sum, source) => sum + source.text.length, 0) > assistantSourceBudget) {
    // Reserve room for every selected record and give the remaining space to longer materials.
    let remaining = assistantSourceBudget;
    const limits = new Map<string, number>();
    const shortestFirst = [...sources].sort((a, b) => a.text.length - b.text.length);
    for (const [index, source] of shortestFirst.entries()) {
      const limit = Math.min(source.text.length, Math.floor(remaining / (sources.length - index)));
      limits.set(source.recordId, limit);
      remaining -= limit;
    }
    sources = sources.map(source => ({ ...source, text: excerpt(source.text, limits.get(source.recordId)!, terms) }));
  }
  return sources;
}

export function preparationSources<T extends Snapshot>(recentFirst: T[], meetingTitle: string) {
  return selectSources(recentFirst, searchTerms(meetingTitle), true);
}
