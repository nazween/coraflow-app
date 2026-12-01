/**
 * The guide in `src/testing/README.md` promises a module author a screen test in under 30 lines. This file keeps the
 * promise honest: it measures the example in the guide, and runs the same steps against a small stand-in screen.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { api } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { keys, useApiQuery } from '@/lib/query';

import { createFakeServer, ok, page, renderWithApp } from '..';

const README = readFileSync(join(__dirname, '..', 'README.md'), 'utf8');

/** The first tsx code block under the heading that starts "Test a screen". */
function guideExample(): string[] {
  const section = README.slice(README.indexOf('## Test a screen'));
  const start = section.indexOf('```tsx');
  const end = section.indexOf('```', start + 6);
  return section.slice(start + 6, end).split('\n').filter((line) => line.trim() !== '');
}

describe('the guide', () => {
  it('shows a screen test in under 30 lines, built on the harness exports', () => {
    const lines = guideExample();
    expect(lines.length).toBeGreaterThan(10);
    expect(lines.length).toBeLessThan(30);
    expect(lines.join('\n')).toContain("from '@/testing'");
    for (const name of ['createFakeServer', 'renderWithApp', 'server.get', 'server.post', 'server.applied', 'server.requests']) {
      expect(lines.join('\n')).toContain(name);
    }
  });

  it('the exports it names exist', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const harness = require('..') as Record<string, unknown>;
    const called = [...README.matchAll(/`(\w+)\(/g)].map((match) => match[1]);
    for (const name of ['createFakeServer', 'renderWithApp', 'renderApp', 'meFixture', 'fakeNotice', 'fakeSocket']) {
      expect(called).toContain(name);
      expect(typeof harness[name]).toBe('function');
    }
    for (const name of ['ok', 'created', 'page', 'paged', 'noContent', 'apiError', 'validationFailed', 'conflict', 'forbidden', 'notFound', 'busy']) {
      expect(README).toContain(`\`${name}\``);
      expect(typeof harness[name]).toBe('function');
    }
    expect(Object.keys(harness.fixtures as object).sort()).toEqual(['admin', 'employee', 'hod', 'hrHod', 'security', 'sysadmin']);
  });
});

/** A stand-in for the module screen the guide calls `ExitPassList`. */
function ExitPassList() {
  const canApprove = useCan('exit_pass.approve');
  const query = useApiQuery(keys('exit_pass').list(), ({ signal }) => api.get<{ id: number; title: string }[]>('/exit-passes', { signal }));
  return (
    <>
      {query.data?.data.map((row) => (
        <View key={row.id}>
          <Text>{row.title}</Text>
          {canApprove ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Approve" onPress={() => void api.post(`/exit-passes/${row.id}/approve`, {})}>
              <Text>Approve</Text>
            </Pressable>
          ) : null}
        </View>
      ))}
    </>
  );
}

it('lists the passes and approves one, once (the guide example, step for step)', async () => {
  const server = createFakeServer();
  server.get('/exit-passes', page([{ id: 1, title: 'Test pass' }]));
  server.post('/exit-passes/:id/approve', (req) => ok({ id: Number(req.params.id) }), { idempotency: 'required' });

  const app = await renderWithApp(<ExitPassList />, {
    session: 'hod',
    caps: ['exit_pass.access', 'exit_pass.approve'],
    server,
  });

  expect(await screen.findByText('Test pass')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));

  await waitFor(() => expect(server.applied('POST /exit-passes/:id/approve')).toHaveLength(1));
  const [sent] = server.requests('POST /exit-passes/:id/approve');
  expect(sent.bearer).toBe(app.token);
  expect(sent.idempotencyKey).toBeTruthy();
});

it('the same screen for a person without the capability shows no Approve button', async () => {
  const server = createFakeServer();
  server.get('/exit-passes', page([{ id: 1, title: 'Test pass' }]));
  await renderWithApp(<ExitPassList />, { session: 'employee', caps: ['exit_pass.access'], server });

  expect(await screen.findByText('Test pass')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
});
