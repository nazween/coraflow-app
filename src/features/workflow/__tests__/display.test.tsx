import React from 'react';
import { Text as NativeText } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';

import { iconElement, iconInk } from '@/ui/display/testing';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { FactsCard } from '../FactsCard';
import { OutBackCard } from '../OutBackCard';
import { ParticipantList } from '../ParticipantList';
import { PersonHeader, personMeta } from '../PersonHeader';
import { StatusPill } from '../StatusPill';
import type { Person } from '../types';

const ALEX: Person = {
  id: 1,
  staff_id: 'TEST0001',
  name: 'Alex Example',
  department: 'Front Office',
  position: 'Guest Relations',
  avatar_url: null,
};
const SAM: Person = { id: null, staff_id: 'TEST0002', name: 'Sam Sample', department: null, position: null };

describe.each(SCHEMES)('StatusPill in %s', (scheme, colors) => {
  it.each([
    { tone: 'teal', icon: 'check', label: 'Approved', fill: colors.tealTint, ink: colors.tealInk },
    { tone: 'coral', icon: 'clock', label: 'Waiting for you', fill: colors.coralTint, ink: colors.coralInk },
    { tone: 'danger', icon: 'x', label: 'Rejected', fill: colors.dangerTint, ink: colors.danger },
    { tone: 'sky', icon: 'clock', label: 'Waiting for HR', fill: colors.skyTint, ink: colors.skyInk },
  ] as const)('$label is an icon and a word on the $tone tint', async ({ tone, icon, label, fill, ink }) => {
    await renderThemed(<StatusPill tone={tone} icon={icon} label={label} />, { scheme });

    // Status is never colour alone: the icon and the word are both there, in the tone's ink.
    expect(screen.getByText(label)).toBeTruthy();
    expect(iconElement(icon)).toBeTruthy();
    expect(iconInk(icon)).toBe(ink.toUpperCase());
    expect(flat(screen.getByTestId('status-pill').props.style).backgroundColor).toBe(fill);
  });
});

describe.each(SCHEMES)('PersonHeader in %s', (scheme, colors) => {
  it('shows a 64 pt avatar, the name at 26 pt in the display face, and "department · position · staff ID"', async () => {
    await renderThemed(<PersonHeader person={ALEX} status={{ tone: 'coral', icon: 'clock', label: 'Waiting for you' }} />, { scheme });

    expect(flat(screen.getByTestId('avatar', { includeHiddenElements: true }).props.style)).toMatchObject({ width: 64, height: 64 });
    const name = screen.getByRole('header', { name: 'Alex Example' });
    expect(flat(name.props.style)).toMatchObject({ fontSize: 26, color: colors.lagoon });
    expect(String(flat(name.props.style).fontFamily)).toBeTruthy();
    expect(screen.getByText('Front Office · Guest Relations · TEST0001')).toBeTruthy();
    expect(screen.getByText('Waiting for you')).toBeTruthy();
  });

  it('leaves out the parts a person does not have, and needs no status', async () => {
    await renderThemed(<PersonHeader person={SAM} />, { scheme });
    expect(screen.getByText('TEST0002')).toBeTruthy();
    expect(screen.queryByTestId('status-pill')).toBeNull();
  });

  it('lets a long name wrap instead of cutting it', async () => {
    await renderThemed(<PersonHeader person={{ ...ALEX, name: 'Alexandria Example-Placeholder of the Longest Name' }} />, { scheme });
    const name = screen.getByRole('header');
    expect(name.props.numberOfLines).toBeUndefined();
    expect(name.props.allowFontScaling).toBe(true);
  });
});

describe('personMeta', () => {
  it('joins what exists with a middle dot', () => {
    expect(personMeta(ALEX)).toBe('Front Office · Guest Relations · TEST0001');
    expect(personMeta({ staff_id: 'TEST0009', department: '  ', position: 'Cook' })).toBe('Cook · TEST0009');
  });
});

describe.each(SCHEMES)('OutBackCard in %s', (scheme, colors) => {
  const props = { out: { time: '14:00', date: 'Tue 24 Nov' }, back: { time: '18:00', date: 'Wed 25 Nov' }, duration: '1 day 4 h' };

  it('shows Out and Back as 30 pt display numerals with equal-width digits, and the duration between', async () => {
    await renderThemed(<OutBackCard {...props} />, { scheme });

    for (const time of ['14:00', '18:00']) {
      const numeral = flat(screen.getByText(time).props.style);
      expect(numeral).toMatchObject({ fontSize: 30, color: colors.lagoon, fontVariant: ['tabular-nums'] });
    }
    expect(screen.getByText('Out')).toBeTruthy();
    expect(screen.getByText('Back')).toBeTruthy();
    expect(screen.getByText('Tue 24 Nov')).toBeTruthy();
    expect(screen.getByText('Wed 25 Nov')).toBeTruthy();
    expect(screen.getByText('1 day 4 h')).toBeTruthy();
    expect(iconElement('arrow-r')).toBeTruthy();
  });

  it('is read as one sentence', async () => {
    await renderThemed(<OutBackCard {...props} />, { scheme });
    expect(screen.getByLabelText('Out 14:00, Tue 24 Nov. Back 18:00, Wed 25 Nov. 1 day 4 h.')).toBeTruthy();
  });

  it('can say other words than Out and Back', async () => {
    await renderThemed(<OutBackCard {...props} outLabel="Leaves" backLabel="Returns" />, { scheme });
    expect(screen.getByText('Leaves')).toBeTruthy();
    expect(screen.getByLabelText(/^Leaves 14:00/)).toBeTruthy();
  });

  it('scales its numerals with the text size up to the display cap of 1.3', async () => {
    await renderThemed(<OutBackCard {...props} />, { scheme });
    expect(screen.getByText('14:00').props.allowFontScaling).toBe(true);
    expect(screen.getByText('14:00').props.maxFontSizeMultiplier).toBe(1.3);
  });
});

describe.each(SCHEMES)('FactsCard in %s', (scheme, colors) => {
  const facts = [
    { label: 'Purpose', value: 'Family visit.' },
    { label: 'Transport', value: 'Seaplane', icon: 'plane' as const },
    { label: 'Going to', value: 'Malé', icon: 'pin' as const },
  ];

  it('draws a key and a value per row, with an icon where one is given', async () => {
    await renderThemed(<FactsCard facts={facts} />, { scheme });

    for (const fact of facts) {
      expect(flat(screen.getByText(fact.label).props.style)).toMatchObject({ color: colors.muted });
      expect(screen.getByText(fact.value)).toBeTruthy();
    }
    expect(iconInk('plane')).toBe(colors.lagoon.toUpperCase());
    expect(iconElement('pin')).toBeTruthy();
    expect(screen.queryByTestId('icon-circle')).toBeNull();
  });

  it('reads each row as one piece, and keeps rows at least 52 pt high', async () => {
    await renderThemed(<FactsCard facts={facts} />, { scheme });
    expect(screen.getByLabelText('Purpose: Family visit.')).toBeTruthy();
    expect(flat(screen.getByLabelText('Transport: Seaplane').props.style).minHeight).toBe(52);
  });

  it('puts a hairline between rows, from 16 pt', async () => {
    await renderThemed(<FactsCard facts={facts} />, { scheme });
    const lines = screen.getAllByTestId('separator', { includeHiddenElements: true });
    expect(lines).toHaveLength(2);
    expect(flat(lines[0].props.style).marginStart).toBe(16);
  });
});

describe.each(SCHEMES)('ParticipantList in %s', (scheme) => {
  it('draws a row per person with the picture, name and department, and the trailing part', async () => {
    await renderThemed(
      <ParticipantList people={[ALEX, SAM]} renderTrailing={(person) => (person.id === 1 ? <NativeText>Host</NativeText> : null)} />,
      { scheme },
    );

    expect(screen.getAllByTestId('participant-list-row', { includeHiddenElements: true })).toHaveLength(2);
    expect(screen.getByText('Alex Example')).toBeTruthy();
    expect(screen.getByText('Front Office · Guest Relations')).toBeTruthy();
    expect(screen.getByText('Sam Sample')).toBeTruthy();
    expect(screen.getByText('Host')).toBeTruthy();
    expect(screen.getAllByTestId('avatar', { includeHiddenElements: true })).toHaveLength(2);
  });

  it('is read with the staff ID: name, department and position, then the ID', async () => {
    await renderThemed(<ParticipantList people={[ALEX]} />, { scheme });
    expect(screen.getByLabelText('Alex Example, Front Office · Guest Relations, TEST0001')).toBeTruthy();
  });

  it('makes each row a button only when asked', async () => {
    const onPressPerson = jest.fn();
    await renderThemed(<ParticipantList people={[ALEX]} onPressPerson={onPressPerson} />, { scheme });
    await fireEvent.press(screen.getByRole('button'));
    expect(onPressPerson).toHaveBeenCalledWith(ALEX);
    await screen.unmount();

    await renderThemed(<ParticipantList people={[ALEX]} />, { scheme });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the empty words, or nothing', async () => {
    await renderThemed(<ParticipantList people={[]} empty={{ title: 'No guests yet', message: 'Add people with the button above.' }} />, { scheme });
    expect(screen.getByText('No guests yet')).toBeTruthy();
    await screen.unmount();

    await renderThemed(<ParticipantList people={[]} />, { scheme });
    expect(screen.queryByTestId('participant-list')).toBeNull();
    expect(screen.queryByTestId('participant-list-empty')).toBeNull();
  });

  it('keeps a person with no staff ID apart from the rest by position', async () => {
    const guests: Person[] = [
      { id: null, staff_id: '', name: 'Guest One' },
      { id: null, staff_id: '', name: 'Guest Two' },
    ];
    await renderThemed(<ParticipantList people={guests} />, { scheme });
    expect(screen.getByText('Guest One')).toBeTruthy();
    expect(screen.getByText('Guest Two')).toBeTruthy();
  });
});
