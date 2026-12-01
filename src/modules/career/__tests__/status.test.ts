import { QueryClient } from '@tanstack/react-query';

import { applyOptimisticStatus, applicantStatusHandler, resetStatusStateForTests } from '../status';
import type { OutboxEntry } from '@/lib/outbox';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

function page(rows: { id: number; status: string }[]) {
  return { data: rows, meta: { next_cursor: null, has_more: false } };
}

function infinite(rows: { id: number; status: string }[]) {
  return { pages: [page(rows)], pageParams: [undefined] };
}

function rowsOf(client: QueryClient, key: unknown[]): { id: number; status: string }[] {
  const data = client.getQueryData<ReturnType<typeof infinite>>(key as never);
  return data ? data.pages.flatMap((p) => p.data) : [];
}

function entry(id: string, jobId: number, applicationId: number): OutboxEntry {
  return {
    id,
    userId: '1',
    module: 'career',
    kind: 'career.applicant_status',
    method: 'PATCH',
    path: `/hr/careers/${jobId}/applicants/${applicationId}`,
    body: { status: 'hired' },
    files: [],
    dependsOn: null,
    notBefore: null,
    createdAt: 0,
    attempts: 1,
    nextAt: null,
    state: 'sending',
    lastError: null,
  };
}

beforeEach(() => {
  resetStatusStateForTests();
  resetToasts();
});

describe('applyOptimisticStatus', () => {
  const people = [
    { id: 301, status: 'pending' },
    { id: 302, status: 'pending' },
  ];

  it('changes the row in the unfiltered list and drops it from a list filtered to another status', () => {
    const client = new QueryClient();
    client.setQueryData(['career', 'applicants', 101, 'all'], infinite(people));
    client.setQueryData(['career', 'applicants', 101, 'pending'], infinite(people));
    client.setQueryData(['career', 'applicants', 101, 'shortlisted'], infinite([]));

    const saved = applyOptimisticStatus(client, '101', 301, 'shortlisted');

    expect(rowsOf(client, ['career', 'applicants', 101, 'all'])).toEqual([
      { id: 301, status: 'shortlisted' },
      { id: 302, status: 'pending' },
    ]);
    expect(rowsOf(client, ['career', 'applicants', 101, 'pending'])).toEqual([{ id: 302, status: 'pending' }]);
    // A list filtered to the new status is left for the refresh: the row is not in it, so nothing was changed there.
    expect(rowsOf(client, ['career', 'applicants', 101, 'shortlisted'])).toEqual([]);
    expect(saved).toHaveLength(2);
  });

  it('keeps the row in a list filtered to the status it moves to', () => {
    const client = new QueryClient();
    client.setQueryData(['career', 'applicants', 101, 'shortlisted'], infinite([{ id: 301, status: 'shortlisted' }]));
    applyOptimisticStatus(client, 101, 301, 'shortlisted');
    expect(rowsOf(client, ['career', 'applicants', 101, 'shortlisted'])).toEqual([{ id: 301, status: 'shortlisted' }]);
  });

  it('leaves the applicants of other jobs, and other queries, alone', () => {
    const client = new QueryClient();
    client.setQueryData(['career', 'applicants', 102, 'all'], infinite(people));
    client.setQueryData(['career', 'list'], infinite(people));
    expect(applyOptimisticStatus(client, 101, 301, 'hired')).toEqual([]);
    expect(rowsOf(client, ['career', 'applicants', 102, 'all'])[0].status).toBe('pending');
    expect(rowsOf(client, ['career', 'list'])[0].status).toBe('pending');
  });

  it('changes a row on a later page, and answers what to put back', () => {
    const client = new QueryClient();
    const key = ['career', 'applicants', 101, 'all'];
    client.setQueryData(key, { pages: [page([{ id: 301, status: 'pending' }]), page([{ id: 302, status: 'pending' }])], pageParams: [undefined, '1'] });
    const saved = applyOptimisticStatus(client, 101, 302, 'hired');
    expect(rowsOf(client, key).map((row) => row.status)).toEqual(['pending', 'hired']);
    expect(saved).toHaveLength(1);
    client.setQueryData(saved[0].queryKey, saved[0].data);
    expect(rowsOf(client, key).map((row) => row.status)).toEqual(['pending', 'pending']);
  });

  it('skips a query that has no data yet or holds something else', () => {
    const client = new QueryClient();
    client.setQueryData(['career', 'applicants', 101, 'all'], 'not a page');
    void client.prefetchQuery({ queryKey: ['career', 'applicants', 101, 'pending'], queryFn: () => new Promise(() => undefined) });
    expect(applyOptimisticStatus(client, 101, 301, 'hired')).toEqual([]);
  });
});

describe('the outbox handler', () => {
  it('shows the server\'s sentence, or a plain one, when an entry is refused', () => {
    applicantStatusHandler.onRejected?.(entry('e1', 101, 301), { status: 422, code: 'validation_failed', message: 'That status is not allowed.' });
    expect(toastStore.get().current).toMatchObject({ message: 'That status is not allowed.', tone: 'danger' });
    applicantStatusHandler.onRejected?.(entry('e2', 101, 301), { status: 404 });
    expect(toastStore.get().current?.message).toBe("That status change wasn't accepted.");
  });

  it('does nothing when it is told of an entry after a restart (there is no cache to change)', () => {
    expect(() => applicantStatusHandler.onDone?.(entry('e3', 101, 301), {})).not.toThrow();
  });
});
