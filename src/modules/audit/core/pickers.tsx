/**
 * The people of CoraAudit and the picker the other audit tasks use to choose one (task C-APP-AUD-01, acceptance 9).
 *
 *   useAuditUsers()     the people with an audit role (get_users): `AuditUser[]`, with their `users.id`, staff ID, department and role
 *   useAllEmployees()   everybody who is not Inactive (get_all_employees): `AuditEmployee[]` (`id`, `name`, `department`; no staff ID)
 *   <AuditPersonPicker> a sheet that searches one of the two lists and hands back an `AuditPerson`
 *
 * Both lists are read once and kept for 10 minutes; the picker searches the kept list on the phone, so typing never calls the server.
 * They are never written to disk (`persist: false`): they hold staff names, departments and (for users) e-mail addresses in bulk.
 *
 * Every audit write that names a person takes `users.id` (`assigned_to`, `lead_user_id`, `user_id` of an attendance): that is `id` here.
 * The workflow kit's `StaffPicker` identifies a person by `staff_id`; the gateway sends no staff ID for an employee, so for that list the
 * picker uses the `users.id` as text in its place (the row then shows the department and that number under the name).
 */
import React, { useCallback } from 'react';
import { useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';

import { StaffPicker, type Person, type StaffPickerProps } from '@/features/opskit';
import { useApiQuery, type ApiFetched, type ApiPage } from '@/lib/query';

import { auditRead, type AuditMeta } from '../api';
import { auditKeys } from '../keys';
import { parseAuditEmployees, parseAuditUsers, type AuditEmployee, type AuditUser } from '../schemas';

/** How long a list of people is kept before it is read again. */
export const PEOPLE_STALE_MS = 10 * 60_000;

/** The most people one search offers. */
export const PEOPLE_RESULT_LIMIT = 50;

const UNREADABLE = "We couldn't read that answer. Try again.";

function rowsOf(data: unknown, name: string): unknown {
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>)[name] : undefined;
}

async function fetchUsers({ signal }: { signal: AbortSignal }): Promise<ApiFetched<AuditUser[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_users', undefined, { signal });
  const rows = rowsOf(data, 'users');
  if (!Array.isArray(rows)) throw new Error(UNREADABLE);
  return { data: parseAuditUsers(rows), meta };
}

async function fetchEmployees({ signal }: { signal: AbortSignal }): Promise<ApiFetched<AuditEmployee[], AuditMeta>> {
  const { data, meta } = await auditRead<unknown>('get_all_employees', undefined, { signal });
  const rows = rowsOf(data, 'employees');
  if (!Array.isArray(rows)) throw new Error(UNREADABLE);
  return { data: parseAuditEmployees(rows), meta };
}

export interface PeopleQueryOptions {
  /** Default true. False reads nothing (a picker that is not open yet). */
  enabled?: boolean;
}

/** The people with an audit role. `data` is the list itself. Kept 10 minutes, never written to disk. */
export function useAuditUsers(options: PeopleQueryOptions = {}): UseQueryResult<AuditUser[]> {
  return useApiQuery<AuditUser[], AuditMeta, AuditUser[]>(auditKeys.users(), fetchUsers, {
    staleTime: PEOPLE_STALE_MS,
    persist: false,
    enabled: options.enabled ?? true,
    select: (page: ApiPage<AuditUser[], AuditMeta>) => page.data,
  });
}

/** Everybody who is not Inactive. `data` is the list itself. Kept 10 minutes, never written to disk. */
export function useAllEmployees(options: PeopleQueryOptions = {}): UseQueryResult<AuditEmployee[]> {
  return useApiQuery<AuditEmployee[], AuditMeta, AuditEmployee[]>(auditKeys.employees(), fetchEmployees, {
    staleTime: PEOPLE_STALE_MS,
    persist: false,
    enabled: options.enabled ?? true,
    select: (page: ApiPage<AuditEmployee[], AuditMeta>) => page.data,
  });
}

/** A person as the audit screens hold one. `id` is `users.id`, which every audit write that names a person takes. */
export interface AuditPerson {
  id: number;
  name: string;
  department: string | null;
  position: string | null;
  /** The staff ID, when the list has one (the people with an audit role do; the list of all employees does not). */
  staffId: string | null;
}

/** Which list the picker searches. `employees` (the default) is everybody; `users` is the people with an audit role. */
export type AuditPersonSource = 'employees' | 'users';

function matches(person: Person, needle: string): boolean {
  if (needle === '') return true;
  return [person.name, person.department, person.position, person.staff_id].some((part) => typeof part === 'string' && part.toLowerCase().includes(needle));
}

/**
 * The list as the workflow kit's `Person` rows, sorted by name. It is read into the same cache entry the hooks above use, and says the
 * same about the disk: `meta.persist` is `false` here too, because a fetch that carries no meta would leave the entry without it (a new
 * entry, or an old one read again) and the persister would then write the list to disk.
 *
 * The read uses the query's own abort signal, never the signal of the search that asked: the entry is shared, and the picker aborts one
 * search as it starts the next, so a later search that joins a read still on its way must not inherit the first search's abort (it
 * would fail with "aborted" and leave the shared entry in error). The picker itself ignores an answer for a search it has given up on.
 */
async function loadPeople(client: QueryClient, source: AuditPersonSource): Promise<Person[]> {
  if (source === 'users') {
    const page = await client.fetchQuery<ApiPage<AuditUser[], AuditMeta>>({
      queryKey: auditKeys.users(),
      queryFn: async ({ signal }) => {
        const fetched = await fetchUsers({ signal });
        return { data: fetched.data, meta: fetched.meta ?? {} };
      },
      staleTime: PEOPLE_STALE_MS,
      meta: { persist: false },
    });
    return page.data
      .map((user): Person => ({ id: user.id, staff_id: user.user_id !== '' ? user.user_id : String(user.id), name: user.name, department: user.department, position: user.position, avatar_url: null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  const page = await client.fetchQuery<ApiPage<AuditEmployee[], AuditMeta>>({
    queryKey: auditKeys.employees(),
    queryFn: async ({ signal }) => {
      const fetched = await fetchEmployees({ signal });
      return { data: fetched.data, meta: fetched.meta ?? {} };
    },
    staleTime: PEOPLE_STALE_MS,
    meta: { persist: false },
  });
  return page.data
    .map((employee): Person => ({ id: employee.id, staff_id: String(employee.id), name: employee.name, department: employee.department, position: null, avatar_url: null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Filters a list of people by what was typed (name, department, position or staff ID), at most 50. Exported for the tests. */
export function searchPeople(people: readonly Person[], query: string): Person[] {
  const needle = query.trim().toLowerCase();
  return people.filter((person) => matches(person, needle)).slice(0, PEOPLE_RESULT_LIMIT);
}

/** The audit person a picker row stands for. */
export function toAuditPerson(person: Person, source: AuditPersonSource = 'employees'): AuditPerson {
  const real = source === 'users' || person.staff_id !== String(person.id);
  return {
    id: person.id ?? 0,
    name: person.name,
    department: person.department ?? null,
    position: person.position ?? null,
    staffId: real ? person.staff_id : null,
  };
}

function toPerson(person: AuditPerson): Person {
  return { id: person.id, staff_id: person.staffId ?? String(person.id), name: person.name, department: person.department, position: person.position, avatar_url: null };
}

export interface AuditPersonPickerProps
  extends Pick<StaffPickerProps, 'visible' | 'onClose' | 'title' | 'subtitle' | 'placeholder' | 'opener' | 'testID'> {
  /** The list to search. Default `employees`. */
  source?: AuditPersonSource;
  /** `single` (the default) closes as soon as a person is tapped. `multi` keeps choosing and has a Done button. */
  mode?: 'single' | 'multi';
  /** Single: the person was tapped. */
  onPick?: (person: AuditPerson) => void;
  /** Multi: Done was pressed with these people. */
  onDone?: (people: AuditPerson[]) => void;
  /** Who is shown as chosen when the picker opens. */
  selected?: readonly AuditPerson[];
  /** Multi: the most people that can be chosen. */
  max?: number;
  /** People not to offer (by `users.id`). */
  excludeIds?: readonly number[];
}

/**
 * Chooses a person from the audit lists: the workflow kit's `StaffPicker` with its search pointed at the kept list of people. Used for
 * the assignee of an action or an issue, the lead of an investigation, the inspector of a schedule and the people of a training session.
 */
export function AuditPersonPicker({
  source = 'employees',
  mode = 'single',
  onPick,
  onDone,
  selected,
  max,
  excludeIds,
  title,
  subtitle,
  placeholder,
  ...rest
}: AuditPersonPickerProps) {
  const client = useQueryClient();
  // A list of ids as one text, so that a new array with the same ids does not make a new search function.
  const excludedKey = (excludeIds ?? []).join(',');
  const search = useCallback(
    async (query: string): Promise<Person[]> => {
      const excluded = new Set(excludedKey === '' ? [] : excludedKey.split(',').map(Number));
      const people = await loadPeople(client, source);
      return searchPeople(
        people.filter((person) => person.id === null || !excluded.has(person.id)),
        query,
      );
    },
    [client, source, excludedKey],
  );
  const common = {
    search,
    selected: selected?.map(toPerson),
    title: title ?? (mode === 'multi' ? 'Choose people' : 'Choose a person'),
    subtitle,
    placeholder: placeholder ?? 'Search by name or department',
    ...rest,
  };

  if (mode === 'multi') {
    return <StaffPicker {...common} mode="multi" max={max} onDone={(people) => onDone?.(people.map((person) => toAuditPerson(person, source)))} />;
  }
  return <StaffPicker {...common} mode="single" onPick={(person) => onPick?.(toAuditPerson(person, source))} />;
}
