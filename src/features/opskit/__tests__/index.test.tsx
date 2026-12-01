import React from 'react';
import { screen } from '@testing-library/react-native';

import * as datetime from '@/features/datetime';
import * as workflow from '@/features/workflow';
import { renderWithHosts } from '@/ui/overlays/testing';

// The three names the Wave C modules take from one place. Importing them by name is the point of this test.
import { DateField, StaffPicker, TimeField, type Person } from '@/features/opskit';
import * as kit from '@/features/opskit';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@shopify/react-native-skia', () => require('../testing/skiaFake').skiaModule);

describe('the operations kit index', () => {
  it('exports every piece of the task', () => {
    for (const name of [
      'SignaturePad',
      'PeriodStepper',
      'MonthStepper',
      'BarChart',
      'LineChart',
      'StatGrid',
      'ExportButton',
      'PhotoStrip',
      'useLiveQuery',
      'useDebouncedCallback',
      'useDraft',
    ]) {
      expect(typeof (kit as Record<string, unknown>)[name]).toMatch(/function|object/);
      expect((kit as Record<string, unknown>)[name]).toBeTruthy();
    }
  });

  it('exports the helpers of period.ts and legacyDates.ts', () => {
    for (const name of [
      'currentPeriodMonth',
      'periodBounds',
      'periodLabel',
      'dayOfPeriod',
      'daysInPeriod',
      'periodCaption',
      'shiftPeriod',
      'currentMonth',
      'shiftMonth',
      'monthLabel',
      'parseLegacy',
      'legacyToIso',
      'legacyDayTime',
      'legacyTime',
      'legacyDay',
      'toLegacyDateTime',
    ]) {
      expect(typeof (kit as Record<string, unknown>)[name]).toBe('function');
    }
  });

  it('hands out the date and time fields and the people picker of the Wave B kits, unchanged', () => {
    expect(DateField).toBe(datetime.DateField);
    expect(TimeField).toBe(datetime.TimeField);
    expect(StaffPicker).toBe(workflow.StaffPicker);
  });

  it('builds no second picker: the only date, time and person pickers of the kit are the Wave B ones', () => {
    const names = Object.keys(kit);
    expect(names.filter((name) => /Picker$/.test(name))).toEqual(['StaffPicker']);
    expect(names.filter((name) => /^(Date|Time|DateTime)Field$/.test(name)).sort()).toEqual(['DateField', 'TimeField']);
  });

  it('exports the Person type of the workflow kit', () => {
    const person: Person = { id: 1, staff_id: 'TEST0001', name: 'Alex Example', department: 'Front Office', position: 'Guest Relations' };
    expect(person.staff_id).toBe('TEST0001');
  });

  it('renders a date field and a time field taken from the kit', async () => {
    await renderWithHosts(
      <>
        <DateField label="Date" value="2026-11-22" onChange={() => undefined} />
        <TimeField label="Departure" value="09:30" onChange={() => undefined} />
      </>,
    );
    expect(screen.getByLabelText('Date, Sun 22 Nov 2026')).toBeTruthy();
    expect(screen.getByLabelText('Departure, 09:30')).toBeTruthy();
  });

  it('exports its gallery entries', () => {
    expect(Array.isArray(kit.opskitStories)).toBe(true);
    expect(kit.opskitStories.length).toBeGreaterThanOrEqual(8);
  });
});
