import { normalizeStatus, parseParticipants, parseTrip, parseTripDetail, parseTrips } from '../schemas';
import { detail, person, trip } from '../testing/portal';

describe('a trip as the server sends it', () => {
  it('is read as it is', () => {
    const read = parseTrip(trip({ id: 7, name: 'Sandbank picnic', joined: true, can: { join: false, leave: true, manage: false, roll_call: false } }));
    expect(read).toMatchObject({
      id: 7,
      name: 'Sandbank picnic',
      location: 'Sample Sandbank',
      max_participants: 10,
      participants_count: 2,
      seats_left: 8,
      status: 'open',
      visibility: 'Public',
      joined: true,
      departed: false,
      returned: false,
      can: { join: false, leave: true, manage: false, roll_call: false },
    });
    expect(read?.created_by?.staff_id).toBe('TEST0901');
  });

  it('works out the seats left when the server leaves them out, and never goes below zero', () => {
    const { seats_left: _left, ...without } = trip({ max_participants: 10, participants_count: 4 });
    expect(parseTrip(without)?.seats_left).toBe(6);
    expect(parseTrip({ ...without, max_participants: 3, participants_count: 5 })?.seats_left).toBe(0);
  });

  it('reads the status in any letter case, and anything it does not know as closed', () => {
    expect(normalizeStatus('Open')).toBe('open');
    expect(normalizeStatus('CANCELLED')).toBe('cancelled');
    expect(normalizeStatus(' closed ')).toBe('closed');
    expect(normalizeStatus('archived')).toBe('closed');
    expect(normalizeStatus(undefined)).toBe('closed');
  });

  it('keeps a missing date as null, so a screen shows a dash', () => {
    const read = parseTrip(trip({ departure_at: null, return_at: '' }));
    expect(read?.departure_at).toBeNull();
    expect(read?.return_at).toBeNull();
  });

  it('treats a missing flag as "no": nothing is shown that the server did not allow', () => {
    const read = parseTrip({ ...trip(), can: undefined, joined: undefined });
    expect(read?.can).toEqual({ join: false, leave: false, manage: false, roll_call: false });
    expect(read?.joined).toBe(false);
  });

  it('has a public link only when the server sent one', () => {
    expect(parseTrip(trip())?.public_url).toBeUndefined();
    expect(parseTrip(trip({ public_url: 'https://example.test/trips/abc' }))?.public_url).toBe('https://example.test/trips/abc');
  });

  it('is refused without an id or a name', () => {
    expect(parseTrip({ ...trip(), id: undefined })).toBeNull();
    expect(parseTrip({ ...trip(), name: '  ' })).toBeNull();
    expect(parseTrip(null)).toBeNull();
    expect(parseTrip('trip')).toBeNull();
  });

  it('leaves a row it cannot read out of a list, and reads the rest', () => {
    const rows = parseTrips([trip({ id: 1 }), { nonsense: true }, trip({ id: 2 })]);
    expect(rows.map((row) => row.id)).toEqual([1, 2]);
    expect(parseTrips({ data: [] })).toEqual([]);
  });
});

describe('a trip with the people on it', () => {
  it('has the staff and the guests', () => {
    const read = parseTripDetail(detail({ third_party: [{ id: 4, name: 'Sample Guest', organization: 'Sample Diving Centre' }] }));
    expect(read?.staff.map((entry) => entry.person.staff_id)).toEqual(['TEST0902', 'TEST0903']);
    expect(read?.third_party).toEqual([{ id: 4, name: 'Sample Guest', organization: 'Sample Diving Centre' }]);
  });

  it('keeps the presence marks and the contact number only when the server sent them', () => {
    const read = parseTripDetail(
      detail({
        staff: [{ person: person(2), present_out: true, present_back: false }, { person: person(3) }],
        third_party: [{ id: 4, name: 'Sample Guest', organization: null, contact_number: '000' }],
      }),
    );
    expect(read?.staff[0]).toMatchObject({ present_out: true, present_back: false });
    expect(read?.staff[1]).not.toHaveProperty('present_out');
    expect(read?.third_party[0].contact_number).toBe('000');
  });

  it('has an activity trail only when the server sent one (the role Admin)', () => {
    expect(parseTripDetail(detail())).not.toHaveProperty('activity');
    const read = parseTripDetail(detail({ activity: [{ at: '2099-03-01T10:12:00+05:00', at_label: 'Sun 1 Mar, 10:12', text: 'Sample Person 2 joined' }] }));
    expect(read?.activity).toEqual([{ at: '2099-03-01T10:12:00+05:00', at_label: 'Sun 1 Mar, 10:12', text: 'Sample Person 2 joined' }]);
    expect(parseTripDetail({ ...detail(), activity: [] })?.activity).toEqual([]);
  });

  it('drops a person with no staff ID and a guest with no name', () => {
    const read = parseTripDetail({ ...detail(), staff: [{ person: { ...person(2), staff_id: '' } }, { person: person(3) }], third_party: [{ id: 1, name: '  ' }] });
    expect(read?.staff).toHaveLength(1);
    expect(read?.third_party).toEqual([]);
  });
});

describe('the people of a trip', () => {
  it('has names and departments, a total and the limit, and no phone numbers', () => {
    const read = parseParticipants({
      staff: [{ person: person(2) }],
      third_party: [{ id: 4, name: 'Sample Guest', organization: 'Sample Diving Centre', contact_number: '000' }],
      total: 2,
      max: 12,
    });
    expect(read.total).toBe(2);
    expect(read.max).toBe(12);
    expect(read.third_party).toEqual([{ id: 4, name: 'Sample Guest', organization: 'Sample Diving Centre' }]);
    expect(JSON.stringify(read)).not.toContain('000');
  });

  it('counts the total itself when the server leaves it out', () => {
    expect(parseParticipants({ staff: [{ person: person(2) }], third_party: [] }).total).toBe(1);
    expect(parseParticipants(null)).toEqual({ staff: [], third_party: [], total: 0, max: 0 });
  });
});
