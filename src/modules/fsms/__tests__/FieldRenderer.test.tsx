/**
 * The form renderer: one component per field kind, driven by the server's definition (not hard-coded per form). Every kind the
 * website's FsmsForms defines is drawn here from a fixture definition: number (with its unit and the number pad), time, date,
 * select, staff, bool, checklist and text; and a kind the app does not know is drawn as text.
 */
import React, { useState } from 'react';
import { View } from 'react-native';
import { configure, fireEvent, screen } from '@testing-library/react-native';

import { renderWithApp } from '@/testing';
import { Text } from '@/ui';

import { FieldRenderer, ChoiceList, hintOf, labelOf } from '../board/components/FieldRenderer';
import type { FormValue } from '../board/entryForm';
import { FORMS } from '../board/testing/fixtures';
import { parseBootstrap, type ChecklistItem, type FieldDef, type StaffMember } from '../schemas';

configure({ asyncUtilTimeout: 4000 });

const bootstrap = parseBootstrap({
  me: { id: 1, name: 'Test Cook', is_admin: false, can_verify: false, forms: [], outlets: null },
  outlets: [],
  forms: FORMS,
  unit_types: [],
  services: [],
  today: '2026-11-22',
});
const forms = bootstrap?.forms ?? {};
const field = (form: string, name: string): FieldDef => forms[form].fields.find((item) => item.name === name) as FieldDef;

const STAFF: StaffMember[] = [
  { id: 5, name: 'Test Cook One' },
  { id: 6, name: 'Test Cook Two' },
];
const AREAS: ChecklistItem[] = [
  { id: 1, name: 'Test floor', frequency: 'D', due: true },
  { id: 2, name: 'Test oven', frequency: 'W', due: false },
  { id: 3, name: 'Test fryer', frequency: 'D', due: true },
];

function Harness({ def, initial, error }: { def: FieldDef; initial: FormValue; error?: string | null }) {
  const [value, setValue] = useState<FormValue>(initial);
  return (
    <View>
      <FieldRenderer field={def} value={value} onChange={setValue} staff={STAFF} checklist={AREAS} error={error} testID="f" />
      <Text testID="value">{JSON.stringify(value)}</Text>
    </View>
  );
}
const value = () => JSON.parse(screen.getByTestId('value').props.children as string);
const show = (def: FieldDef, initial: FormValue, error?: string | null) => renderWithApp(<Harness def={def} initial={initial} error={error} />, { session: 'employee' });

describe('number', () => {
  it('has its unit in the label and opens the number pad', async () => {
    await show(field('temp_log', 'actual_temp'), '');
    const input = screen.getByLabelText('Actual (INT), °C');
    expect(['numbers-and-punctuation', 'numeric']).toContain(input.props.keyboardType);
    expect(screen.queryByText('Optional')).toBeNull();
  });

  it('lets only a number be typed: digits, one decimal point or comma, a minus sign first', async () => {
    await show(field('temp_log', 'actual_temp'), '');
    const input = screen.getByLabelText('Actual (INT), °C');
    await fireEvent.changeText(input, '4a.5');
    expect(value()).toBe('4.5');
    await fireEvent.changeText(input, '-18,5');
    expect(value()).toBe('-18,5');
    await fireEvent.changeText(input, '1-8..2');
    expect(value()).toBe('18.2');
  });

  it('says an optional field is optional, a later field can wait, and shows a sentence about a wrong value', async () => {
    await show(field('temp_log', 'display_temp'), '', 'Display (EXT) must be a number');
    expect(screen.getByText('Display (EXT) must be a number')).toBeTruthy();
    expect(hintOf(field('temp_log', 'display_temp'))).toBe('Optional');
    expect(hintOf(field('thawing', 'defrosted_temp'))).toBe('Can be filled in later');
    expect(hintOf(field('dishwasher_temp', 'surface_temp'))).toBe('Weekly, and every time the final rinse is below 82°C.');
    expect(hintOf(field('temp_log', 'actual_temp'))).toBeUndefined();
    expect(labelOf(field('temp_log', 'actual_temp'))).toBe('Actual (INT), °C');
    expect(labelOf(field('thawing', 'food'))).toBe('Food');
  });
});

describe('time and date', () => {
  it('shows a time as it was given, in a field with its label', async () => {
    await show(field('temp_log', 'check_time'), '14:05');
    expect(screen.getByLabelText('Check done at, 14:05')).toBeTruthy();
    expect(screen.getByText('14:05')).toBeTruthy();
  });

  it('shows a date written for people', async () => {
    await show(field('thawing', 'expiry'), '2026-12-01');
    expect(screen.getByLabelText('Original expiry, Tue 1 Dec 2026')).toBeTruthy();
    expect(screen.getByText('Tue 1 Dec 2026')).toBeTruthy();
  });
});

describe('select and staff', () => {
  it('lists the options of the definition as rows and chooses one', async () => {
    await show(field('cooking', 'kind'), '');
    expect(screen.getByText('Cook or reheat')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Cook' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Reheat' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Reheat' }));
    expect(value()).toBe('reheat');
    expect(screen.getByRole('radio', { name: 'Reheat', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Cook', checked: false })).toBeTruthy();
  });

  it('keeps long option words whole', async () => {
    await show(field('cooking', 'category'), 'poultry');
    expect(screen.getByText('Ground meat or seafood (68°C)')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Poultry (74°C)', checked: true })).toBeTruthy();
  });

  it('clears the choice of a field that may be left empty on a second tap, and keeps the choice of a required one', async () => {
    const optional: FieldDef = { ...field('cooking', 'kind'), required: false };
    await show(optional, 'cook');
    expect(screen.getByText('Cook or reheat (optional)')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Cook', checked: true }));
    expect(value()).toBe('');
    expect(screen.getByRole('radio', { name: 'Cook', checked: false })).toBeTruthy();
    screen.unmount();

    await show(field('cooking', 'kind'), 'cook');
    await fireEvent.press(screen.getByRole('radio', { name: 'Cook', checked: true }));
    expect(value()).toBe('cook');
  });

  it('lists the team members of the outlet and chooses one by id', async () => {
    await show(field('personal_hygiene', 'member'), '');
    await fireEvent.press(screen.getByRole('radio', { name: 'Test Cook Two' }));
    expect(value()).toBe('6');
  });

  it('says so when there is nobody to choose from', async () => {
    await renderWithApp(<ChoiceList label="Team member" options={[]} value="" onChange={() => {}} empty="No team members are set up for this outlet." />, { session: 'employee' });
    expect(screen.getByText('No team members are set up for this outlet.')).toBeTruthy();
  });
});

describe('bool and checklist', () => {
  it('is a tick row that switches on and off', async () => {
    await show(field('personal_hygiene', 'h1'), false);
    const tick = screen.getByRole('checkbox', { name: /Clean uniform/ });
    await fireEvent.press(tick);
    expect(value()).toBe(true);
    await fireEvent.press(screen.getByRole('checkbox', { name: /Clean uniform/ }));
    expect(value()).toBe(false);
  });

  it('lists the cleaning areas with how often they are done, and keeps the ticks in the order they were made', async () => {
    await show(field('cleaning_checklist', 'items'), []);
    expect(screen.getByText('Areas cleaned')).toBeTruthy();
    expect(screen.getByText('Weekly · already done this week')).toBeTruthy();
    await fireEvent.press(screen.getByRole('checkbox', { name: /Test fryer/ }));
    await fireEvent.press(screen.getByRole('checkbox', { name: /Test floor/ }));
    expect(value()).toEqual([3, 1]);
    await fireEvent.press(screen.getByRole('checkbox', { name: /Test fryer/ }));
    expect(value()).toEqual([1]);
  });

  it('says so when the outlet has no cleaning areas', async () => {
    const Empty = () => <FieldRenderer field={field('cleaning_checklist', 'items')} value={[]} onChange={() => {}} staff={[]} checklist={[]} testID="f" />;
    await renderWithApp(<Empty />, { session: 'employee' });
    expect(screen.getByText(/No cleaning areas are set up for this outlet/)).toBeTruthy();
  });
});

describe('text and the kinds the app does not know', () => {
  it('is one line of up to 300 characters', async () => {
    await show(field('thawing', 'food'), '');
    const input = screen.getByLabelText('Food');
    expect(input.props.maxLength).toBe(300);
    await fireEvent.changeText(input, 'Test fish');
    expect(value()).toBe('Test fish');
  });

  it('draws a kind it does not know as text, so a form the server adds later can still be filled in', async () => {
    await show({ name: 'sig', label: 'Signature', type: 'signature', required: false }, '');
    await fireEvent.changeText(screen.getByLabelText('Signature'), 'Test Cook');
    expect(value()).toBe('Test Cook');
  });
});

describe('every field of every form of the fixture', () => {
  it('is drawn from its definition, with its label', async () => {
    const all = Object.values(forms).flatMap((form) => form.fields.map((item) => ({ form: form.type, item })));
    expect(new Set(all.map(({ item }) => item.type))).toEqual(new Set(['time', 'number', 'text', 'select', 'bool', 'date', 'checklist', 'staff']));

    function Everything() {
      return (
        <View>
          {all.map(({ form, item }) => (
            <FieldRenderer
              key={`${form}-${item.name}`}
              field={item}
              value={item.type === 'bool' ? false : item.type === 'checklist' ? [] : ''}
              onChange={() => {}}
              staff={STAFF}
              checklist={AREAS}
              testID={`field-${form}-${item.name}`}
            />
          ))}
        </View>
      );
    }
    await renderWithApp(<Everything />, { session: 'employee' });
    for (const { form, item } of all) expect(screen.getByTestId(`field-${form}-${item.name}`)).toBeTruthy();
  });
});
