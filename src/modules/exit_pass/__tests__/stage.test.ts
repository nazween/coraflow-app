import { PASS_STAGES } from '../types';
import { ROUTE_LABELS, STAGE_STATUS, passRoute, rejectedTitle, showsQr, stageStatus } from '../stage';
import { parsePass } from '../schemas';
import { rawPass } from '../testing/portal';

describe('the pill of each stage', () => {
  it('has the words of the brief, each with an icon', () => {
    expect(stageStatus('hod_pending').label).toBe('Waiting for HOD');
    expect(stageStatus('hr_pending').label).toBe('Waiting for HR');
    expect(stageStatus('approved').label).toBe('Approved');
    expect(stageStatus('cleared').label).toBe('Left the island');
    expect(stageStatus('rejected').label).toBe('Rejected');
    expect(stageStatus('gate_rejected').label).toBe('Stopped at the gate');
    for (const stage of PASS_STAGES) {
      expect(STAGE_STATUS[stage].icon).toBeTruthy();
      expect(STAGE_STATUS[stage].label).toBeTruthy();
    }
  });

  it('shows a refusal in the danger tone and an approval in teal, never by colour alone', () => {
    expect(stageStatus('rejected').tone).toBe('danger');
    expect(stageStatus('gate_rejected').tone).toBe('danger');
    expect(stageStatus('approved').tone).toBe('teal');
    expect(stageStatus('cleared').tone).toBe('teal');
  });
});

describe('the approval route', () => {
  it('lists head of department, Human Resources and Security at the jetty, in that order', () => {
    expect(ROUTE_LABELS).toEqual({ hod: 'Head of department', hr: 'Human Resources', security: 'Security at the jetty' });
    const route = passRoute(parsePass(rawPass({ stage: 'hr_pending' }))!);
    expect(route.map((step) => [step.key, step.label, step.state])).toEqual([
      ['hod', 'Head of department', 'done'],
      ['hr', 'Human Resources', 'now'],
      ['security', 'Security at the jetty', 'waiting'],
    ]);
    expect(route[0].by).toBe('Test Hod');
  });

  it('puts the reason on the step where the pass was refused', () => {
    const route = passRoute(parsePass(rawPass({ stage: 'rejected', reject_reason: 'Short-staffed' }))!);
    expect(route[0]).toMatchObject({ key: 'hod', state: 'rejected', remarks: 'Short-staffed' });
    expect(route[1].remarks).toBeNull();
  });

  it('makes the route from the stage when an older answer has no steps', () => {
    const pass = parsePass(rawPass({ stage: 'approved', steps: [] }))!;
    expect(passRoute(pass).map((step) => step.state)).toEqual(['done', 'done', 'now']);
    expect(passRoute({ ...pass, stage: 'hod_pending' }).map((step) => step.state)).toEqual(['now', 'waiting', 'waiting']);
    expect(passRoute({ ...pass, stage: 'gate_rejected' }).map((step) => step.state)).toEqual(['done', 'done', 'rejected']);
  });

  it('marks the step that refused it when an older answer has no steps', () => {
    const pass = parsePass(rawPass({ stage: 'rejected', steps: [] }))!;
    expect(passRoute({ ...pass, rejected_at_step: 'hod' }).map((step) => step.state)).toEqual(['rejected', 'waiting', 'waiting']);
    expect(passRoute({ ...pass, rejected_at_step: 'hr' }).map((step) => step.state)).toEqual(['done', 'rejected', 'waiting']);
    expect(passRoute({ ...pass, rejected_at_step: null }).map((step) => step.state)).toEqual(['rejected', 'waiting', 'waiting']);
  });

  it('names who refused it', () => {
    expect(rejectedTitle({ stage: 'rejected', rejected_at_step: 'hod' })).toMatch(/head of department/);
    expect(rejectedTitle({ stage: 'rejected', rejected_at_step: 'hr' })).toMatch(/Human Resources/);
    expect(rejectedTitle({ stage: 'rejected', rejected_at_step: 'system' })).toMatch(/not approved in time/);
    expect(rejectedTitle({ stage: 'gate_rejected', rejected_at_step: null })).toMatch(/Security/);
  });
});

describe('when the QR code shows', () => {
  it('only while the pass is approved', () => {
    for (const stage of PASS_STAGES) {
      expect(showsQr({ stage, qr_value: '12' })).toBe(stage === 'approved');
    }
    expect(showsQr({ stage: 'approved', qr_value: '' })).toBe(false);
  });
});
