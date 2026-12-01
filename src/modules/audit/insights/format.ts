/**
 * Words the analytics, activity and settings screens show. Status is always an icon and a word.
 */
import type { IconName } from '@/ui';

import { auditDateTime, type LegacyZone } from '../dates';
import type { ActivityRow } from '../schemas';

import { ACTIVITY_ACTIONS, type SectionTrend } from './schemas';

const ACTION_LABELS = new Map(ACTIVITY_ACTIONS.map((action) => [action.value, action.label]));

export function humanize(value: string): string {
  const words = value.replace(/[_-]+/g, ' ').trim();
  if (words === '') return value;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const SETTING_LABELS: Record<string, string> = {
  app_name: 'App name',
  timezone: 'Timezone',
  score_display: 'Score display',
  auto_fail_label: 'Auto-fail label',
  default_action_priority: 'Default action priority',
  action_due_days: 'Action due days',
  company_name: 'Company name',
  scoring_method: 'Default scoring method',
};

export function settingLabel(key: string): string {
  return SETTING_LABELS[key] ?? humanize(key);
}

export function choiceLabel(value: string): string {
  return humanize(value);
}

/** One decimal when the score has a fraction, otherwise a whole number. */
export function scoreText(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '–';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** An inspection average with the website's percent sign. A missing score stays a dash, with no sign. */
export function scorePercent(value: number | null): string {
  const text = scoreText(value);
  return text === '–' ? text : `${text}%`;
}

export function countCompare(current: number, previous: number, days: number): string {
  const diff = current - previous;
  if (diff === 0) return `Same as the previous ${days} days`;
  const word = Math.abs(diff) === 1 ? 'one' : String(Math.abs(diff));
  return diff > 0 ? `${word} more than the previous ${days} days` : `${word} fewer than the previous ${days} days`;
}

export function scoreCompare(current: number, previous: number, days: number): string {
  const diff = Math.round((current - previous) * 10) / 10;
  if (diff === 0) return `Same as the previous ${days} days`;
  return diff > 0 ? `${scoreText(diff)} higher than the previous ${days} days` : `${scoreText(Math.abs(diff))} lower than the previous ${days} days`;
}

export function trendWord(trend: SectionTrend): string {
  if (trend === 'up') return 'Up';
  if (trend === 'down') return 'Down';
  return 'No change';
}

export function trendIcon(trend: SectionTrend): IconName {
  if (trend === 'up') return 'check';
  if (trend === 'down') return 'alert';
  return 'minus';
}

const FLAGGED_WORDS: Record<string, string> = {
  completed: 'Completed',
  open: 'Open',
  in_progress: 'In progress',
  on_hold: 'On hold',
  no_action: 'No action',
};

export function flaggedWord(status: string): string {
  return FLAGGED_WORDS[status] ?? humanize(status);
}

export function flaggedIcon(status: string): IconName {
  if (status === 'completed') return 'check';
  if (status === 'in_progress' || status === 'on_hold') return 'clock';
  return 'alert';
}

export function activityUser(row: ActivityRow): string {
  const name = row.user_name?.trim() ?? '';
  return name === '' ? 'System' : name;
}

export function activityAction(action: string): string {
  return ACTION_LABELS.get(action as (typeof ACTIVITY_ACTIONS)[number]['value']) ?? humanize(action);
}

export function activityResource(row: ActivityRow): string {
  const type = row.resource_type ? humanize(row.resource_type) : 'Record';
  return row.resource_id ? `${type} ${row.resource_id}` : type;
}

export function activityWhen(row: ActivityRow, zone?: LegacyZone): string {
  const text = auditDateTime(row.created_at, zone);
  return text === '' ? 'Unknown time' : text;
}
