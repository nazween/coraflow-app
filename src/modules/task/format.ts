/**
 * Dates and sentences of the task screens. Dates come from the API as "YYYY-MM-DD" (or ISO with +05:00) and are shown in Maldives
 * time through the datetime kit, never through the phone's own zone.
 */
import { diffDays, formatDateTime, formatDay, formatTime, todayYmd, toMvt } from '@/features/datetime';
import type { Person } from '@/features/workflow';

import { priorityInfo, statusInfo } from './status';
import type { Task, TaskScope } from './types';

/** "Due Tue 24 Nov", or "No due date". */
export function dueText(task: Pick<Task, 'due_date'>): string {
  const day = formatDay(task.due_date);
  return day === '' ? 'No due date' : `Due ${day}`;
}

/** "Starts Mon 23 Nov", or "". */
export function startText(task: Pick<Task, 'start_date'>): string {
  const day = formatDay(task.start_date);
  return day === '' ? '' : `Starts ${day}`;
}

/** A day for a fact row: "Tue 24 Nov 2026", or "Not set". */
export function dayFact(value: string | null): string {
  const text = value ? formatDay(value) : '';
  if (text === '') return 'Not set';
  const parts = toMvt(value);
  const year = parts && parts.y !== toMvt(todayYmd())?.y ? ` ${parts.y}` : '';
  return `${text}${year}`;
}

/** How far off a due day is, for the detail's due line: "Due today", "Due tomorrow", "3 days overdue", or "" when it is further away. */
export function dueNote(task: Pick<Task, 'due_date' | 'overdue'>): string {
  if (!task.due_date) return '';
  const ahead = diffDays(todayYmd(), task.due_date);
  if (task.overdue) {
    const late = -ahead;
    if (late < 1) return '';
    return late === 1 ? '1 day overdue' : `${late} days overdue`;
  }
  if (ahead === 0) return 'Due today';
  if (ahead === 1) return 'Due tomorrow';
  return '';
}

/** "Mon 23 Nov, 14:05" for a comment. The year is left out: a thread is about this week. */
export function commentTime(iso: string | number): string {
  const day = formatDay(iso);
  const time = formatTime(iso);
  if (day === '' && time === '') return '';
  return time === '' ? day : `${day}, ${time}`;
}

/** The full stamp of a moment for a screen reader: "Mon 23 Nov 2026, 14:05". */
export function commentStamp(iso: string | number): string {
  return formatDateTime(iso);
}

/** Two staff IDs name the same person (the portal compares them without case). */
export function samePerson(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === 'string' && typeof b === 'string' && a !== '' && a.toLowerCase() === b.toLowerCase();
}

export interface OtherPerson {
  /** "From" (the person who gave it) or "To" (the person it was given to). */
  direction: 'From' | 'To';
  person: Person | null;
}

/**
 * The other person of a row. On "To me" it is who gave the task; on "By me" it is who got it. On History it is whichever of the two
 * is not me, and a task I gave to myself shows me.
 */
export function otherPerson(task: Pick<Task, 'assigned_to' | 'assigned_by'>, scope: TaskScope, meStaffId: string | null | undefined): OtherPerson {
  if (scope === 'to_me') return { direction: 'From', person: task.assigned_by };
  if (scope === 'by_me') return { direction: 'To', person: task.assigned_to };
  const assigneeIsMe = samePerson(meStaffId, task.assigned_to.staff_id);
  if (assigneeIsMe && task.assigned_by && !samePerson(meStaffId, task.assigned_by.staff_id)) return { direction: 'From', person: task.assigned_by };
  return { direction: 'To', person: task.assigned_to };
}

/**
 * The line under a title: "From Test Boss", "To Test Cook", or "Given to yourself" when I am both. An old task that names no
 * assigner is not called mine: it shows nothing where the unknown person would be.
 */
export function otherPersonText(task: Pick<Task, 'assigned_to' | 'assigned_by'>, scope: TaskScope, meStaffId: string | null | undefined): string {
  const bothMe =
    samePerson(meStaffId, task.assigned_to.staff_id) && task.assigned_by !== null && task.assigned_by !== undefined && samePerson(meStaffId, task.assigned_by.staff_id);
  if (bothMe) return 'Given to yourself';
  const { direction, person } = otherPerson(task, scope, meStaffId);
  const name = person?.name?.trim() || person?.staff_id?.trim() || '';
  return name === '' ? '' : `${direction} ${name}`;
}

/** The accessibility label of a row of a list. */
export function taskSummary(task: Task, scope: TaskScope, meStaffId: string | null | undefined): string {
  const parts = [
    task.title,
    `${priorityInfo(task.priority).label} priority`,
    statusInfo(task.status).label,
    dueText(task),
  ];
  if (task.overdue) parts.push('Overdue');
  const other = otherPersonText(task, scope, meStaffId);
  if (other !== '') parts.push(other);
  return parts.join(', ');
}
