import { ROUTE_ICONS, STEP_LABELS, itemsLabel, pillFor, returnLine, routeSteps, stageSentence, supplierLine } from '../stage';
import { parseGatePass, parseGatePassRows, type PassStage } from '../schemas';
import { pass, pending, wireRow } from '../testing/fixtures';

const STAGES: PassStage[] = ['purchasing', 'finance', 'security', 'receiver_pending', 'items_received_pending', 'completed', 'rejected'];

describe('the pill', () => {
  it('says "Waiting for you" when the person may decide the pass', () => {
    const [row] = parseGatePassRows([wireRow(pending(1))]);
    expect(pillFor(row)).toEqual({ tone: 'coral', icon: 'clock', label: 'Waiting for you' });
  });

  it('names the step a pass waits at, with an icon and a word, never colour alone', () => {
    const labels = STAGES.map((stage) => {
      const [row] = parseGatePassRows([wireRow(pass(1, { stage }))]);
      const look = pillFor(row);
      expect(look.icon).toBeTruthy();
      expect(look.label.length).toBeGreaterThan(0);
      return look.label;
    });
    expect(labels).toEqual(['Waiting for Purchasing', 'Waiting for Finance', 'Waiting for Security', 'Approved', 'With the receiver', 'Completed', 'Rejected']);
  });

  it('has one plain sentence for each stage', () => {
    for (const stage of STAGES) expect(stageSentence(stage).endsWith('.')).toBe(true);
  });
});

describe('the approval route', () => {
  const stepsOf = (stage: PassStage) => routeSteps(parseGatePass(pass(1, { stage })));

  it('lists the four steps and the two forms, in that order, for a pass that is still in the chain', () => {
    expect(stepsOf('finance').map((step) => step.key)).toEqual(['prepared', 'purchasing', 'finance', 'security', 'receiver', 'items_received']);
    expect(stepsOf('finance').map((step) => step.label)).toEqual([
      'Prepared',
      'Purchasing & Store',
      'Finance',
      'Security',
      'Receiver form',
      'Items received',
    ]);
  });

  it('derives the two forms from the stage', () => {
    const states = (stage: PassStage) =>
      stepsOf(stage)
        .slice(4)
        .map((step) => step.state);
    expect(states('purchasing')).toEqual(['waiting', 'waiting']);
    expect(states('security')).toEqual(['waiting', 'waiting']);
    expect(states('receiver_pending')).toEqual(['now', 'waiting']);
    expect(states('items_received_pending')).toEqual(['done', 'now']);
    expect(states('completed')).toEqual(['done', 'done']);
  });

  it('says who signed each form and when, once it is signed', () => {
    const steps = stepsOf('completed');
    expect(steps[4]).toMatchObject({ by: 'Test Receiver', at: 'Sun 22 Nov 2026, 10:00' });
    expect(steps[5]).toMatchObject({ by: 'Test Collector', at: 'Tue 24 Nov 2026, 10:00' });
  });

  it('says who the next form waits for', () => {
    expect(stepsOf('receiver_pending')[4].by).toBe('the receiver');
    expect(stepsOf('items_received_pending')[5].by).toBe('the person receiving the items');
  });

  it('shows the time of an approval in Maldives time', () => {
    const [prepared] = stepsOf('purchasing');
    expect(prepared.at).toBe('Fri 20 Nov 2026, 09:00');
  });

  it('leaves the two forms out of a rejected pass, and keeps the step that rejected it', () => {
    const steps = stepsOf('rejected');
    expect(steps.map((step) => step.key)).toEqual(['prepared', 'purchasing', 'finance', 'security']);
    expect(steps.find((step) => step.state === 'rejected')?.key).toBe('purchasing');
  });

  it('has a dot icon for each step that can wait', () => {
    for (const key of Object.keys(STEP_LABELS).filter((name) => name !== 'prepared')) expect(ROUTE_ICONS[key]).toBeTruthy();
  });
});

describe('small words', () => {
  it('counts items', () => {
    expect(itemsLabel(1)).toBe('1 item');
    expect(itemsLabel(3)).toBe('3 items');
  });

  it('words the day an item is expected back, and says nothing without one', () => {
    expect(returnLine('2026-12-15')).toBe('Return by Tue 15 Dec 2026');
    expect(returnLine(null)).toBeNull();
    expect(returnLine('')).toBeNull();
    expect(returnLine('not a day')).toBeNull();
  });

  it('says so when a pass has no supplier name', () => {
    const [row] = parseGatePassRows([wireRow(pass(1, { supplier: { business_name: ' ', contact: '', contact_person: '' } }))]);
    expect(supplierLine(row)).toBe('No supplier named');
  });
});
