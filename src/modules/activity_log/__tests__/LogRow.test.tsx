import { screen, within } from '@testing-library/react-native';

import { renderThemed } from '@/ui/primitives/testing';

import {
  SigninLogRow,
  UserLogRow,
  actionPill,
  signinLogSubtitle,
  signinLogTitle,
  userLogSubtitle,
  userLogTitle,
} from '../components/LogRow';
import { NO_TIME_LABEL, TrailRow } from '../components/TrailRow';
import { parseSigninLog, parseUserLog } from '../schemas';
import { signinLog, trailEntry, userLog } from '../testing/fixtures';

const [user] = parseUserLog([userLog(1)]);
const [signin] = parseSigninLog([signinLog(1)]);

describe('the text of a row', () => {
  it('names the person, then the role and the stored date text', () => {
    expect(userLogTitle(user)).toBe('Test Person 01');
    expect(userLogSubtitle(user)).toBe('Employee · Mon, Nov 23, 2026 9:01 AM');
  });

  it('falls back to the email, then the phone number, then to "Unknown person"', () => {
    expect(userLogTitle({ ...user, user_name: null })).toBe('person01@example.test');
    expect(userLogTitle({ ...user, user_name: null, email: null })).toBe('7000001');
    expect(userLogTitle({ ...user, user_name: null, email: null, phone_number: null })).toBe('Unknown person');
  });

  it('leaves out what is missing, and has no second line when nothing is left', () => {
    expect(userLogSubtitle({ ...user, role: null })).toBe('Mon, Nov 23, 2026 9:01 AM');
    expect(userLogSubtitle({ ...user, role: null, at: null })).toBeUndefined();
  });

  it('puts the staff ID in brackets after the name in the sign-in log', () => {
    expect(signinLogTitle(signin)).toBe('Test Person 01 (TP9001)');
    expect(signinLogTitle({ ...signin, name: null })).toBe('TP9001');
    expect(signinLogTitle({ ...signin, staff_id: null })).toBe('Test Person 01');
    expect(signinLogTitle({ ...signin, name: null, staff_id: null })).toBe('Unknown person');
    expect(signinLogSubtitle(signin)).toBe('Has log in with PIN (app) · Tue, Nov 24, 2026 8:01 AM');
    expect(signinLogSubtitle({ ...signin, description: null, at: null })).toBeUndefined();
  });
});

describe('actionPill', () => {
  it('gives Update a sky pill with a pencil and Delete a red pill with a cross', () => {
    expect(actionPill('Update')).toEqual({ label: 'Update', icon: 'pencil', tone: 'sky' });
    expect(actionPill('Delete')).toEqual({ label: 'Delete', icon: 'x-circle', tone: 'danger' });
  });

  it('ignores letter case and spaces around the word, and shows the stored word for the rest', () => {
    expect(actionPill(' update ')?.label).toBe('Update');
    expect(actionPill('DELETE')?.tone).toBe('danger');
    expect(actionPill('Create')).toEqual({ label: 'Create', icon: 'history', tone: 'grey' });
  });

  it('gives nothing for no action', () => {
    expect(actionPill(null)).toBeNull();
    expect(actionPill('  ')).toBeNull();
  });
});


describe('the rows', () => {
  it('draws a user log row with its pill, and no chevron: it does not open anything', async () => {
    await renderThemed(<UserLogRow entry={user} />);
    const row = within(screen.getByTestId('user-log-row-101'));
    expect(row.getByText('Test Person 01')).toBeTruthy();
    expect(row.getByText('Update')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('draws a sign-in row without a pill', async () => {
    await renderThemed(<SigninLogRow entry={signin} />);
    expect(screen.getByText('Test Person 01 (TP9001)')).toBeTruthy();
    expect(screen.queryByTestId('pill')).toBeNull();
  });
});

describe('TrailRow', () => {
  const entry = trailEntry(5);

  it('shows the trail\'s time text and the sentence, and reads them as one sentence', async () => {
    await renderThemed(<TrailRow entry={entry} />);
    expect(screen.getByText('10 Nov 2026, 10:05:00')).toBeTruthy();
    expect(screen.getByText('Test Person 05 (TP9005) changed the trip')).toBeTruthy();
    expect(screen.getByTestId('trail-row').props.accessibilityLabel).toBe('10 Nov 2026, 10:05:00. Test Person 05 (TP9005) changed the trip');
  });

  it('never shows `at` itself: only the label', async () => {
    await renderThemed(<TrailRow entry={entry} />);
    expect(screen.queryByText(/2026-11-10T/)).toBeNull();
  });

  it('says so when there is no time text', async () => {
    await renderThemed(<TrailRow entry={{ at: null, at_label: '  ', text: 'Something happened' }} />);
    expect(screen.getByText(NO_TIME_LABEL)).toBeTruthy();
  });
});
