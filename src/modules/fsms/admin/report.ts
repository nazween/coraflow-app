/**
 * The month report as the reports screen lists it (parity row FSMS-11): the numbers worked out the way the website's report page
 * works them out, and nothing more. The report is a list, not a chart: the website shows none.
 */
import type { FormDef } from '../schemas';
import type { FsmsMissedCheck, FsmsReport, FsmsReportDeviation, FsmsReportPerson, FsmsReportTile, FsmsReportTotals } from './schemas';

/** What stands where a record kept as needed would have a completion. */
export const NO_COMPLETION = 'n/a';

export const MISSED_STILL_OPEN = 'Missed, still open today';
export const MISSED_NOT_RECORDED = 'Not recorded';

/** A percentage with one decimal (`95.7`), and 0 of nothing, as the website's `pct`. */
export function percent(part: number, of: number): number {
  return of ? Math.round((part / of) * 1000) / 10 : 0;
}

/** The checks done on schedule of those a record expected. Null for a record kept as needed: it has no schedule. */
export function tileCompletion(tile: Pick<FsmsReportTile, 'expected' | 'missed' | 'as_needed'>): number | null {
  return tile.as_needed ? null : percent(tile.expected - tile.missed, tile.expected);
}

export function completionText(value: number | null): string {
  return value === null ? NO_COMPLETION : `${value}%`;
}

/** "6 of 10 records verified · 3 lines entered late", in the singular when there is one. */
export function recordsText(totals: Pick<FsmsReportTotals, 'records' | 'verified' | 'late'>): string {
  const records = `${totals.verified} of ${totals.records} ${totals.records === 1 ? 'record' : 'records'} verified`;
  const late = `${totals.late} ${totals.late === 1 ? 'line' : 'lines'} entered late`;
  return `${records} · ${late}`;
}

/** When a missed check was due: its time, or the day, week or month it belonged to. */
export function dueText(missed: Pick<FsmsMissedCheck, 'due' | 'cadence'>): string {
  if (missed.due) return missed.due;
  if (missed.cadence === 'week') return 'that week';
  if (missed.cadence === 'month') return 'that month';
  return 'that day';
}

export function missedState(missed: Pick<FsmsMissedCheck, 'still_open'>): string {
  return missed.still_open ? MISSED_STILL_OPEN : MISSED_NOT_RECORDED;
}

export interface TileReport {
  key: string;
  form: string;
  title: string;
  subtitle: string;
  ref: string;
  expected: number;
  done: number;
  missed: number;
  deviations: number;
  late: number;
  asNeeded: boolean;
  /** A percentage, or null for a record kept as needed. */
  completion: number | null;
}

export type MissedReport = FsmsMissedCheck & { dueText: string; stateLabel: string };

/** `share` is the person's part of the lines recorded, from 0 to 1. */
export type PersonReport = FsmsReportPerson & { share: number };

/** One record form the CSV export covers, with how many of the outlet's records use it. */
export interface ExportForm {
  form: string;
  label: string;
  ref: string;
  /** The form definition's icon name, as the board draws it. */
  icon: string;
  tiles: number;
}

export interface ReportModel {
  month: string;
  to: string;
  totals: FsmsReportTotals;
  tiles: TileReport[];
  missed: MissedReport[];
  deviations: FsmsReportDeviation[];
  people: PersonReport[];
  /** The completion of the month as a percentage, or n/a. */
  completionText: string;
  verifiedText: string;
  /** Each record form once, in the order the records show it. */
  formsToExport: ExportForm[];
}

/** Each record form of the list once, with how many records use it (the export is one file per record form). */
export function formsToExport(tiles: readonly Pick<FsmsReportTile, 'form'>[], formDefs: Record<string, Pick<FormDef, 'label' | 'ref' | 'icon'>>): ExportForm[] {
  const forms: ExportForm[] = [];
  for (const tile of tiles) {
    const found = forms.find((form) => form.form === tile.form);
    if (found) found.tiles += 1;
    else forms.push({ form: tile.form, label: formDefs[tile.form]?.label ?? tile.form, ref: formDefs[tile.form]?.ref ?? '', icon: formDefs[tile.form]?.icon ?? '', tiles: 1 });
  }
  return forms;
}

/** The report ready to list, or null when there is none. */
export function mapReport(report: FsmsReport | null, formDefs: Record<string, Pick<FormDef, 'label' | 'ref' | 'icon'>>): ReportModel | null {
  if (!report) return null;
  const most = report.people.reduce((largest, person) => Math.max(largest, person.entries), 0);
  return {
    month: report.month,
    to: report.to,
    totals: report.totals,
    tiles: report.per.map((tile) => ({
      key: tile.key,
      form: tile.form,
      title: tile.title,
      subtitle: tile.subtitle,
      ref: tile.ref,
      expected: tile.expected,
      done: tile.done,
      missed: tile.missed,
      deviations: tile.deviations,
      late: tile.late,
      asNeeded: tile.as_needed,
      completion: tileCompletion(tile),
    })),
    missed: report.missed.map((missed) => ({ ...missed, dueText: dueText(missed), stateLabel: missedState(missed) })),
    deviations: report.deviations,
    people: report.people.map((person) => ({ ...person, share: most ? person.entries / most : 0 })),
    completionText: completionText(report.totals.completion),
    verifiedText: recordsText(report.totals),
    formsToExport: formsToExport(report.per, formDefs),
  };
}
