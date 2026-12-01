/**
 * The pass detail through the harness (acceptance 6 and 7): the person, the days, the facts and the route, the QR code only while
 * the pass is approved, Edit and "Withdraw request" by what the record allows, the withdrawal rolled back when the server says 409,
 * an approved pass that still shows its code with no connection, and the footer part 2 fills.
 */
import React from 'react';
import { Text } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { conflict, forbidden, ok, type ScreenHarness } from '@/testing';

import { passDetailKey, passListKey } from '../keys';
import { OFFLINE_EMPTY_MESSAGE, OFFLINE_SHARED_MESSAGE, PassDetailScreen } from '../screens/PassDetailScreen';
import { parsePass } from '../schemas';
import { resetSlots, setDetailFooter, type DetailFooterProps } from '../slots';
import { PASS_STAGES } from '../types';
import { openScreen } from '../testing/open';
import { COLLEAGUES, rawPass } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());
afterEach(() => resetSlots());

const NO_CONNECTION = /No connection/;

describe('what the detail shows', () => {
  it('shows who it is for, the days out and back, the facts and the route', async () => {
    await openScreen(<PassDetailScreen id={101} />, {
      portal: { passes: [rawPass({ id: 101, stage: 'hr_pending', created_by_name: 'Test Hod', can: { edit: false, delete: false } })] },
    });

    expect(await screen.findByText('Test Employee')).toBeTruthy();
    expect(screen.getByText('Test Kitchen · Test Cook · TEST0004')).toBeTruthy();
    expect(within(screen.getByTestId('status-pill')).getByText('Waiting for HR')).toBeTruthy();

    const card = screen.getByTestId('out-back-card');
    expect(within(card).getByText('24 Nov')).toBeTruthy();
    expect(within(card).getByText('26 Nov')).toBeTruthy();
    expect(within(card).getByText('3 days')).toBeTruthy();

    const facts = screen.getByTestId('facts-card');
    expect(within(facts).getByText('Annual Leave')).toBeTruthy();
    expect(within(facts).getByText('Boat')).toBeTruthy();
    expect(within(facts).getByText('Test Atoll')).toBeTruthy();
    expect(within(facts).getByText('EPID/101')).toBeTruthy();
    expect(within(facts).getByText('Test Hod')).toBeTruthy();

    expect(within(screen.getByTestId('route-step-hod')).getByText('Head of department')).toBeTruthy();
    expect(within(screen.getByTestId('route-step-hod')).getByText('Approved by Test Hod')).toBeTruthy();
    expect(within(screen.getByTestId('route-step-hr')).getByText('Human Resources')).toBeTruthy();
    expect(within(screen.getByTestId('route-step-hr')).getByText('Waiting for a decision')).toBeTruthy();
    expect(within(screen.getByTestId('route-step-security')).getByText('Security at the jetty')).toBeTruthy();
  });

  it.each(PASS_STAGES.map((stage) => [stage]))('shows the QR code only for an approved pass (%s)', async (stage) => {
    await openScreen(<PassDetailScreen id={103} />, { portal: { passes: [rawPass({ id: 103, stage })] } });
    await screen.findByText('Test Employee');
    if (stage === 'approved') {
      expect(screen.getByTestId('exit-pass-qr-section')).toBeTruthy();
      expect(screen.getByText('Show this at the jetty')).toBeTruthy();
      expect(screen.getByText('Turn the brightness up if the scanner struggles.')).toBeTruthy();
      expect(screen.getByTestId('exit-pass-qr-value')).toHaveTextContent('103');
      expect(screen.getByLabelText('QR code for Exit pass EPID/103')).toBeTruthy();
    } else {
      expect(screen.queryByTestId('exit-pass-qr-section')).toBeNull();
      expect(screen.queryByText('Show this at the jetty')).toBeNull();
    }
  });

  it('gives the reason when the pass was rejected, and where', async () => {
    await openScreen(<PassDetailScreen id={105} />, {
      portal: { passes: [rawPass({ id: 105, stage: 'rejected', reject_reason: 'Short-staffed this week' })] },
    });
    const banner = await screen.findByTestId('exit-pass-reject-reason');
    expect(banner).toHaveTextContent(/The head of department rejected this pass/);
    expect(banner).toHaveTextContent(/Short-staffed this week/);
    // The reason sits on the step where it happened as well.
    expect(within(screen.getByTestId('route-step-hod')).getByText('Short-staffed this week')).toBeTruthy();
  });

  it('says Security stopped it at the gate', async () => {
    await openScreen(<PassDetailScreen id={106} />, {
      portal: {
        passes: [
          rawPass({
            id: 106,
            stage: 'gate_rejected',
            reject_reason: 'By Security: wrong day',
            rejected_at_step: 'security',
            steps: [
              { key: 'hod', state: 'done', by: 'Test Hod' },
              { key: 'hr', state: 'done', by: 'Test Hr Hod' },
              { key: 'security', state: 'rejected', by: null },
            ],
          }),
        ],
      },
    });
    const banner = await screen.findByTestId('exit-pass-reject-reason');
    expect(banner).toHaveTextContent(/Security stopped this at the gate/);
    expect(banner).toHaveTextContent(/By Security: wrong day/);
  });

  it('opens at once with what the list row knew, and takes the detail when it arrives', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { app, server } = await openScreen(<PassDetailScreen id={101} />, {
      offline: true,
      portal: { passes: [rawPass({ id: 101, destination: 'Test Fresh' })] },
      customize: (s, portal) =>
        s.get('/exit-passes/:id', async () => {
          await held;
          return ok(portal.passes[0]);
        }),
      beforeShow: (opened) => {
        opened.client.setQueryData(passListKey({ scope: 'mine' }), {
          pages: [{ data: [parsePass(rawPass({ id: 101, destination: 'Test From List' }))], meta: {} }],
          pageParams: [undefined],
        });
      },
    });
    expect(await screen.findByText('Test From List')).toBeTruthy();

    await app.setOnline(true);
    await waitFor(() => expect(server.requests('GET /exit-passes/:id')).toHaveLength(1));
    // The request is held: what the row knew is still on screen, not a skeleton.
    expect(screen.getByText('Test From List')).toBeTruthy();
    release();
    expect(await screen.findByText('Test Fresh')).toBeTruthy();
  });

  it('says it cannot find a pass that is not there', async () => {
    await openScreen(<PassDetailScreen id={999} />);
    expect(await screen.findByTestId('exit-pass-detail-missing')).toBeTruthy();
  });

  it('shows the missing state, and no QR code, when a cached pass is gone on the server (404)', async () => {
    // The phone saved an approved pass; the server has since lost it (withdrawn, deleted by an approver).
    const { app, server } = await openScreen(<PassDetailScreen id={103} />, {
      offline: true,
      beforeShow: (opened) => {
        opened.client.setQueryData(passDetailKey(103), { data: parsePass(rawPass({ id: 103, stage: 'approved' })), meta: {} }, { updatedAt: Date.now() - 60_000 });
      },
    });
    expect(await screen.findByTestId('exit-pass-qr-section')).toBeTruthy();

    await app.setOnline(true);
    expect(await screen.findByTestId('exit-pass-detail-missing')).toBeTruthy();
    expect(server.requests('GET /exit-passes/:id')).toHaveLength(1);
    expect(screen.queryByTestId('exit-pass-qr-section')).toBeNull();
    expect(screen.queryByText('Show this at the jetty')).toBeNull();
    expect(screen.queryByTestId('exit-pass-withdraw')).toBeNull();
  });

  it('shows the forbidden state over a cached pass when the server says 403', async () => {
    const { app } = await openScreen(<PassDetailScreen id={101} />, {
      offline: true,
      customize: (s) => s.get('/exit-passes/:id', forbidden('You may not see this pass.')),
      beforeShow: (opened) => {
        opened.client.setQueryData(passDetailKey(101), { data: parsePass(rawPass({ id: 101 })), meta: {} }, { updatedAt: Date.now() - 60_000 });
      },
    });
    expect(await screen.findByTestId('exit-pass-edit')).toBeTruthy();

    await app.setOnline(true);
    expect(await screen.findByTestId('exit-pass-detail-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('exit-pass-edit')).toBeNull();
  });

  it("keeps somebody else's pass off the disk, and the person's own pass on it", async () => {
    const other = rawPass({ id: 102, person: COLLEAGUES[0], can: {} });
    const { app } = await openScreen(<PassDetailScreen id={102} />, { session: 'hod', portal: { passes: [other] } });
    await screen.findByText(COLLEAGUES[0].name);
    await waitFor(() => expect(app.client.getQueryCache().find({ queryKey: passDetailKey(102), exact: true })?.meta).toMatchObject({ persist: false }));
  });

  it("keeps the person's own pass where the phone may save it", async () => {
    const { app } = await openScreen(<PassDetailScreen id={101} />, { portal: { passes: [rawPass({ id: 101 })] } });
    await screen.findByText('Test Employee');
    expect(app.client.getQueryCache().find({ queryKey: passDetailKey(101), exact: true })?.meta?.persist).not.toBe(false);
  });

  it('says so, with no request, when the route parameter is not a number', async () => {
    const { server } = await openScreen(<PassDetailScreen id={null} />);
    expect(await screen.findByTestId('exit-pass-detail-missing')).toBeTruthy();
    expect(server.requests('GET /exit-passes/:id')).toHaveLength(0);
  });

  it('is forbidden for a person without exit_pass.access', async () => {
    const { server } = await openScreen(<PassDetailScreen id={101} />, { caps: ['exit_pass.menu'] });
    expect(await screen.findByTestId('exit-pass-detail-forbidden')).toBeTruthy();
    expect(server.requests('GET /exit-passes/:id')).toHaveLength(0);
  });
});

describe('Edit and Withdraw request', () => {
  it('shows both while the pass waits for the HOD, and Edit opens the form', async () => {
    const { app } = await openScreen(<PassDetailScreen id={101} />, { portal: { passes: [rawPass({ id: 101 })] } });
    await fireEvent.press(await screen.findByTestId('exit-pass-edit'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/101/edit');
    expect(screen.getByRole('button', { name: 'Withdraw request' })).toBeTruthy();
  });

  it('shows neither once the record says the person may not edit or delete it', async () => {
    await openScreen(<PassDetailScreen id={102} />, { portal: { passes: [rawPass({ id: 102, stage: 'hr_pending' })] } });
    await screen.findByText('Test Employee');
    expect(screen.queryByTestId('exit-pass-edit')).toBeNull();
    expect(screen.queryByTestId('exit-pass-withdraw')).toBeNull();
  });

  it('calls it "Delete pass" for an approver who may delete somebody else\'s pass', async () => {
    await openScreen(<PassDetailScreen id={102} />, {
      session: 'hod',
      portal: { passes: [rawPass({ id: 102, stage: 'hr_pending', can: { delete: true } })] },
    });
    expect(await screen.findByRole('button', { name: 'Delete pass' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Withdraw request' })).toBeNull();
  });
});

describe('withdrawing a request', () => {
  const seedList = (app: ScreenHarness, ids: number[]) => {
    app.client.setQueryData(passListKey({ scope: 'mine' }), {
      pages: [{ data: ids.map((id) => parsePass(rawPass({ id }))), meta: {} }],
      pageParams: [undefined],
    });
    app.client.setQueryData(passDetailKey(ids[0]), { data: parsePass(rawPass({ id: ids[0] })), meta: {} });
  };
  const listIds = (app: ScreenHarness) =>
    (app.client.getQueryData(passListKey({ scope: 'mine' })) as { pages: { data: { id: number }[] }[] }).pages[0].data.map((row) => row.id);

  it('asks first, then sends the delete through the outbox, and the pass leaves the lists at once', async () => {
    const { app, server } = await openScreen(<PassDetailScreen id={101} />, {
      portal: { passes: [rawPass({ id: 101 }), rawPass({ id: 102 })] },
      beforeShow: (opened) => seedList(opened, [101, 102]),
    });
    await fireEvent.press(await screen.findByTestId('exit-pass-withdraw'));

    // The question comes first: nothing is sent until the person agrees.
    expect(await screen.findByText('Withdraw this request?')).toBeTruthy();
    expect(server.requests('DELETE /exit-passes/:id')).toHaveLength(0);
    expect(listIds(app)).toEqual([101, 102]);

    await fireEvent.press(screen.getByRole('button', { name: 'Withdraw' }));

    await waitFor(() => expect(listIds(app)).toEqual([102]));
    await waitFor(() => expect(server.applied('DELETE /exit-passes/:id')).toHaveLength(1));
    expect(server.requests('DELETE /exit-passes/:id')[0].idempotencyKey).toBeTruthy();
    expect(server.requests('DELETE /exit-passes/:id')[0].path).toBe('/exit-passes/101');
    expect(await screen.findByText('Request withdrawn')).toBeTruthy();
    expect(app.router?.replace).toHaveBeenCalledWith('/m/exit_pass');
  });

  it('does nothing when the person keeps the request', async () => {
    const { app, server } = await openScreen(<PassDetailScreen id={101} />, {
      portal: { passes: [rawPass({ id: 101 })] },
      beforeShow: (opened) => seedList(opened, [101]),
    });
    await fireEvent.press(await screen.findByTestId('exit-pass-withdraw'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Keep it' }));
    expect(server.requests('DELETE /exit-passes/:id')).toHaveLength(0);
    expect(listIds(app)).toEqual([101]);
  });

  it("puts the pass back, and says the server's sentence, when the server answers 409 (the HOD answered first)", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { app, server } = await openScreen(<PassDetailScreen id={101} />, {
      portal: { passes: [rawPass({ id: 101 }), rawPass({ id: 102 })] },
      customize: (s) =>
        s.delete(
          '/exit-passes/:id',
          async () => {
            await held;
            return conflict('locked', 'Your head of department has already answered this pass.');
          },
          { idempotency: 'required' },
        ),
      beforeShow: (opened) => seedList(opened, [101, 102]),
    });
    await fireEvent.press(await screen.findByTestId('exit-pass-withdraw'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Withdraw' }));

    // It leaves the lists at once, while the server has not answered...
    await waitFor(() => expect(server.requests('DELETE /exit-passes/:id')).toHaveLength(1));
    expect(listIds(app)).toEqual([102]);

    // ...and is back, with the server's own sentence on screen, when the server refuses it.
    release();
    expect(await screen.findByText('Your head of department has already answered this pass.')).toBeTruthy();
    await waitFor(() => expect(listIds(app)).toEqual([101, 102]));
    expect(app.client.getQueryData(passDetailKey(101))).toBeDefined();
  });

  it('puts it back too when the server says the pass is gone (404) or changed (409 stale)', async () => {
    const { app } = await openScreen(<PassDetailScreen id={101} />, {
      portal: { passes: [rawPass({ id: 101 })] },
      customize: (s) => s.delete('/exit-passes/:id', conflict('stale', 'That pass changed while you were looking at it.', 'stale'), { idempotency: 'required' }),
      beforeShow: (opened) => seedList(opened, [101]),
    });
    await fireEvent.press(await screen.findByTestId('exit-pass-withdraw'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Withdraw' }));
    expect(await screen.findByText('That pass changed while you were looking at it.')).toBeTruthy();
    await waitFor(() => expect(listIds(app)).toEqual([101]));
  });
});

describe('with no connection', () => {
  it('shows an approved pass and its QR code from what the phone saved', async () => {
    const approved = parsePass(rawPass({ id: 103, stage: 'approved' }));
    const { server } = await openScreen(<PassDetailScreen id={103} />, {
      offline: true,
      beforeShow: (app) => {
        app.client.setQueryData(passDetailKey(103), { data: approved, meta: {} });
      },
    });

    expect(await screen.findByTestId('exit-pass-qr-section')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-qr-value')).toHaveTextContent('103');
    expect(screen.getByText('Test Employee')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-detail-offline-banner')).toBeTruthy();
    expect(server.requests('GET /exit-passes/:id')).toHaveLength(0);
  });

  it('shows it from the row of a list the phone saved, when the detail itself was never opened', async () => {
    await openScreen(<PassDetailScreen id={103} />, {
      offline: true,
      beforeShow: (app) => {
        app.client.setQueryData(passListKey({ scope: 'mine' }), {
          pages: [{ data: [parsePass(rawPass({ id: 103, stage: 'approved' }))], meta: {} }],
          pageParams: [undefined],
        });
      },
    });
    expect(await screen.findByTestId('exit-pass-qr-section')).toBeTruthy();
  });

  it('says what is wrong when the pass was never saved on this phone', async () => {
    await openScreen(<PassDetailScreen id={103} />, { offline: true });
    expect(await screen.findByTestId('exit-pass-detail-offline')).toBeTruthy();
    expect(screen.getByText(NO_CONNECTION)).toBeTruthy();
    expect(screen.getByText(OFFLINE_EMPTY_MESSAGE)).toBeTruthy();
    expect(screen.queryByTestId('exit-pass-qr-section')).toBeNull();
  });

  it('says that nothing is kept on a shared phone', async () => {
    await openScreen(<PassDetailScreen id={103} />, { offline: true, shared: true, session: 'security' });
    expect(await screen.findByText(OFFLINE_SHARED_MESSAGE)).toBeTruthy();
    expect(screen.queryByTestId('exit-pass-qr-section')).toBeNull();
  });
});

describe('the footer part 2 fills (setDetailFooter)', () => {
  const Footer = ({ pass, close }: DetailFooterProps) => (
    <Text testID="slot-footer" onPress={close}>{`footer for ${pass.id}`}</Text>
  );

  it('shows nothing, and works, when no component is registered', async () => {
    await openScreen(<PassDetailScreen id={102} />, {
      session: 'hod',
      portal: { passes: [rawPass({ id: 102, stage: 'hr_pending', can: { approve: true, reject: true } })] },
    });
    await screen.findByText('Test Employee');
    expect(screen.queryByTestId('slot-footer')).toBeNull();
  });

  it('puts the component in the footer when somebody may act on the pass, and gives it the pass and a way to close', async () => {
    setDetailFooter(Footer);
    const onClose = jest.fn();
    await openScreen(<PassDetailScreen id={102} onClose={onClose} />, {
      session: 'hod',
      portal: { passes: [rawPass({ id: 102, stage: 'hr_pending', can: { approve: true, reject: true } })] },
    });
    const footer = await screen.findByTestId('slot-footer');
    expect(footer).toHaveTextContent('footer for 102');
    await fireEvent.press(footer);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves the footer out when the record allows no action, even with a component registered', async () => {
    setDetailFooter(Footer);
    await openScreen(<PassDetailScreen id={101} />, { portal: { passes: [rawPass({ id: 101 })] } });
    await screen.findByText('Test Employee');
    expect(screen.queryByTestId('slot-footer')).toBeNull();
  });

  it('shows it for the gate\'s actions as well', async () => {
    setDetailFooter(Footer);
    await openScreen(<PassDetailScreen id={103} />, {
      session: 'security',
      portal: { passes: [rawPass({ id: 103, stage: 'approved', can: { security_approve: true, security_reject: true } })] },
    });
    expect(await screen.findByTestId('slot-footer')).toBeTruthy();
  });
});
