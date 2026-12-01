/**
 * What a manager does from an event's detail (EVT-09, EVT-11, EVT-12, EVT-14, EVT-15) through the harness against a stand-in portal:
 * the "Manage" button on the hub and the block of actions on the detail, by what the person and the event allow; "Add places"
 * (a stepper that cannot go below the people on the event, one write through the outbox, the places change at once and go back
 * when the server refuses); "Share link" (the system share sheet with the public link); Delete (after a question that names the
 * event); and Edit and "Tell staff", which open their screens.
 */
import { AccessibilityInfo, Share } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { forbidden, validationFailed } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { holdWrites, individual, teamEvent } from '../../testing/portal';
import { resetOutboxState } from '../../outbox';
import { resetSlots } from '../../slots';
import { resetManageState } from '../outbox';
import { MANAGE_CAN, PUBLIC_URL, managed } from '../testing/portal';
import { openDetail, openUpcoming } from '../testing/open';

// A loaded machine (many test runs at once) can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 15000 });

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetOutboxState();
  resetManageState();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  resetSlots();
  jest.restoreAllMocks();
});

const toastMessage = () => toastStore.get().current?.message;
const NO_CAN = { join: true, leave: false, manage: false, broadcast: false, delete: false };

describe('the Manage button on the hub', () => {
  it('shows for a person with event.create and opens the manage list', async () => {
    const { app } = await openUpcoming({ events: [managed()] });
    const button = await screen.findByTestId('event-manage-button');
    expect(button.props.accessibilityLabel).toBe('Manage');
    await fireEvent.press(button);
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/manage');
  });

  it('does not show for an Employee: no event.create', async () => {
    await openUpcoming({ session: 'employee', caps: ['event.access', 'event.menu'], events: [managed()] });
    await screen.findByTestId('event-card-1');
    expect(screen.queryByTestId('event-manage-button')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Manage' })).toBeNull();
  });

  it('does not show for a Super Admin: the capability is not theirs', async () => {
    await openUpcoming({ session: 'admin', caps: ['event.access', 'event.menu', 'home.menu'], events: [managed()] });
    await screen.findByTestId('event-card-1');
    expect(screen.queryByTestId('event-manage-button')).toBeNull();
  });
});

describe('the actions on the detail', () => {
  it('shows Edit, Add places, Tell staff, Share link and Delete for a manager of the event', async () => {
    await openDetail(1, { events: [managed()] });
    const block = await screen.findByTestId('event-actions');
    for (const name of ['Edit', 'Add places', 'Tell staff', 'Share link', 'Delete event']) {
      expect(within(block).getByRole('button', { name: new RegExp(`^${name}`) })).toBeTruthy();
    }
  });

  it('shows nothing to an Employee, whose event says they may do nothing', async () => {
    await openDetail(1, { session: 'employee', caps: ['event.access', 'event.menu'], events: [individual({ id: 1, can: NO_CAN })] });
    await screen.findByTestId('event-detail-name');
    expect(screen.queryByTestId('event-actions')).toBeNull();
  });

  it('shows no Edit to a head of department who did not make the event, even with event.create', async () => {
    await openDetail(1, { session: 'hod', events: [individual({ id: 1, visibility: 'Public', can: NO_CAN })] });
    await screen.findByTestId('event-detail-name');
    expect(screen.queryByTestId('event-action-edit')).toBeNull();
    expect(screen.queryByTestId('event-actions')).toBeNull();
  });

  it('draws only what the event allows: no Share link without a public link, no Delete without can.delete', async () => {
    const withoutLink = managed({ public_url: undefined, visibility: 'Private', can: { ...MANAGE_CAN, delete: false } });
    await openDetail(1, { events: [withoutLink] });
    await screen.findByTestId('event-actions');
    expect(screen.getByTestId('event-action-edit')).toBeTruthy();
    expect(screen.queryByTestId('event-action-share')).toBeNull();
    expect(screen.queryByTestId('event-action-delete')).toBeNull();
  });

  it('does not offer Share link for a link that is not a web address', async () => {
    await openDetail(1, { events: [managed({ public_url: 'javascript:alert(1)' })] });
    await screen.findByTestId('event-actions');
    expect(screen.queryByTestId('event-action-share')).toBeNull();
  });

  it('opens the edit form and the broadcast screen', async () => {
    const { app } = await openDetail(1, { events: [managed()] });
    await fireEvent.press(await screen.findByTestId('event-action-edit'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/1/edit');
    await fireEvent.press(screen.getByTestId('event-action-tell'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/event/1/broadcast');
  });

  it('works for a team event too', async () => {
    await openDetail(2, { events: [teamEvent({ id: 2, can: { ...MANAGE_CAN }, public_url: PUBLIC_URL })] });
    expect(await screen.findByTestId('event-action-places')).toBeTruthy();
  });
});

describe('Add places', () => {
  const people = [2, 3, 4, 5, 6];

  async function openSheet(events = [managed({ max_participants: 6 }, people)]) {
    const opened = await openDetail(1, { events });
    await fireEvent.press(await screen.findByTestId('event-action-places'));
    await screen.findByTestId('event-capacity-stepper');
    return opened;
  }

  it('starts from the places the event has and says how many are taken and left', async () => {
    await openSheet();
    expect(screen.getByTestId('event-capacity-summary')).toHaveTextContent('6 places, 5 taken, 1 left');
    expect(screen.getByTestId('event-capacity-floor')).toHaveTextContent('Not fewer than the 5 people on it.');
    expect(screen.getByRole('button', { name: 'Save places' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('cannot go below the people on the event', async () => {
    await openSheet();
    const less = screen.getByRole('button', { name: /One less/ });
    await fireEvent.press(less);
    expect(screen.getByTestId('event-capacity-summary')).toHaveTextContent('5 places, 5 taken, 0 left');
    expect(screen.getByRole('button', { name: /One less/ }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: /One less/ }));
    expect(screen.getByTestId('event-capacity-summary')).toHaveTextContent(/^5 places, 5 taken/);
  });

  it('adds 5 or 10 at once', async () => {
    await openSheet();
    await fireEvent.press(screen.getByRole('button', { name: 'Add 5 places' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add 10 places' }));
    expect(screen.getByTestId('event-capacity-summary')).toHaveTextContent('21 places, 5 taken, 16 left');
  });

  it('sends PATCH {id}/capacity once, through the outbox, with a key, and the places change at once', async () => {
    const { server, portal } = await openSheet();
    const release = holdWrites(portal);
    await fireEvent.press(screen.getByRole('button', { name: 'Add 5 places' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save places' }));

    // At once: the detail already says 11 places, before the server has answered.
    expect(await screen.findByText('5 of 11 places taken')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('event-capacity-stepper')).toBeNull());
    release();

    await waitFor(() => expect(server.applied('PATCH /events/:id/capacity')).toHaveLength(1));
    const [sent] = server.requests('PATCH /events/:id/capacity');
    expect(sent.body).toEqual({ max_participants: 11 });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.events[0].event.max_participants).toBe(11);
    expect(screen.getByText('5 of 11 places taken')).toBeTruthy();
  });

  it('goes back to the places it had, and says why, when the server refuses the number', async () => {
    const { server, portal } = await openSheet();
    server.patch(
      '/events/:id/capacity',
      async () => {
        await portal.hold;
        return validationFailed({ max_participants: ['New capacity (11) cannot be less than current participants (12).'] });
      },
      { idempotency: 'required' },
    );
    const release = holdWrites(portal);
    await fireEvent.press(screen.getByRole('button', { name: 'Add 5 places' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save places' }));
    expect(await screen.findByText('5 of 11 places taken')).toBeTruthy();
    release();

    await waitFor(() => expect(toastMessage()).toBe('New capacity (11) cannot be less than current participants (12).'));
    expect(await screen.findByText('5 of 6 places taken')).toBeTruthy();
  });

  it('starts again from the event\'s places when it is opened again without saving', async () => {
    await openSheet();
    await fireEvent.press(screen.getByRole('button', { name: 'Add 10 places' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('event-capacity-stepper')).toBeNull());
    await fireEvent.press(screen.getByTestId('event-action-places'));
    expect(await screen.findByTestId('event-capacity-summary')).toHaveTextContent('6 places, 5 taken, 1 left');
  });
});

describe('Share link', () => {
  it('opens the system share sheet with the public link', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
    await openDetail(1, { events: [managed()] });
    await fireEvent.press(await screen.findByTestId('event-action-share'));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: PUBLIC_URL, message: 'Beach football: sign up here' }));
  });

  it('says so when the phone could not open the share sheet', async () => {
    jest.spyOn(Share, 'share').mockRejectedValue(new Error('no share sheet'));
    await openDetail(1, { events: [managed()] });
    await fireEvent.press(await screen.findByTestId('event-action-share'));
    await waitFor(() => expect(toastMessage()).toBe("We couldn't open the share sheet. Try again."));
  });
});

describe('Delete', () => {
  const confirmAction = () => screen.findByTestId('action-sheet-action-0');

  it('asks first, naming the event, and sends nothing when the answer is Cancel', async () => {
    const { server } = await openDetail(1, { events: [managed()] });
    await fireEvent.press(await screen.findByTestId('event-action-delete'));
    expect(await screen.findByText('Delete Beach football?')).toBeTruthy();
    expect(screen.getByText("This removes the event and everyone's place on it. It can't be undone.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));
    await waitFor(() => expect(screen.queryByText('Delete Beach football?')).toBeNull());
    expect(server.requests('DELETE /events/:id')).toHaveLength(0);
  });

  it('deletes the event once, through the outbox, and goes back', async () => {
    const { server, portal, app } = await openDetail(1, { events: [managed()] });
    await fireEvent.press(await screen.findByTestId('event-action-delete'));
    await fireEvent.press(await confirmAction());

    await waitFor(() => expect(server.applied('DELETE /events/:id')).toHaveLength(1));
    expect(server.requests('DELETE /events/:id')[0].idempotencyKey).toBeTruthy();
    expect(portal.events).toHaveLength(0);
    expect(toastMessage()).toBe('Event deleted');
    const left = (app.router?.back as jest.Mock).mock.calls.length + (app.router?.replace as jest.Mock).mock.calls.length;
    expect(left).toBeGreaterThan(0);
  });
});

describe('with a refusal of the server', () => {
  it('shows the server\'s sentence when a delete is refused, and the event is still there', async () => {
    const { server, portal } = await openDetail(1, { events: [managed()] });
    server.delete('/events/:id', forbidden('Only the person who made it can delete it.'), { idempotency: 'required' });
    await fireEvent.press(await screen.findByTestId('event-action-delete'));
    await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));
    await waitFor(() => expect(toastMessage()).toBe('Only the person who made it can delete it.'));
    expect(portal.events).toHaveLength(1);
  });
});
