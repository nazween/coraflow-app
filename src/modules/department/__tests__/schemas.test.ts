import {
  DEPARTMENT_NAME_MAX,
  MESSAGE_NAME_REQUIRED,
  MESSAGE_NAME_TOO_LONG,
  departmentFormSchema,
  departmentListSchema,
  departmentSchema,
  renamedDepartmentSchema,
} from '../schemas';

describe('the payloads of the Departments endpoints', () => {
  it('reads a department: id, name and the number of Active people', () => {
    expect(departmentSchema.parse({ id: 4, name: 'Test Kitchen', staff_count: 12 })).toEqual({
      id: 4,
      name: 'Test Kitchen',
      staff_count: 12,
    });
  });

  it('accepts numbers that arrive as text, and drops keys it does not know', () => {
    expect(departmentSchema.parse({ id: '4', name: 'Test Kitchen', staff_count: '0', extra: true })).toEqual({
      id: 4,
      name: 'Test Kitchen',
      staff_count: 0,
    });
  });

  it('refuses a department without a usable id, a name, or a count', () => {
    expect(departmentSchema.safeParse({ id: 0, name: 'A', staff_count: 1 }).success).toBe(false);
    expect(departmentSchema.safeParse({ id: 1, staff_count: 1 }).success).toBe(false);
    expect(departmentSchema.safeParse({ id: 1, name: 'A', staff_count: -1 }).success).toBe(false);
    expect(departmentSchema.safeParse({ id: 1, name: 'A', staff_count: 1.5 }).success).toBe(false);
    expect(departmentSchema.safeParse({ id: 1, name: 'A', staff_count: 'many' }).success).toBe(false);
  });

  it('reads the list, and an empty list', () => {
    expect(departmentListSchema.parse([])).toEqual([]);
    expect(
      departmentListSchema.parse([
        { id: 1, name: 'Test Kitchen', staff_count: 3 },
        { id: 2, name: 'Test Operations', staff_count: 0 },
      ]),
    ).toHaveLength(2);
    expect(departmentListSchema.safeParse({ id: 1 }).success).toBe(false);
  });

  it('reads a rename answer with the number of people on the old name', () => {
    expect(renamedDepartmentSchema.parse({ id: 4, name: 'Test Galley', staff_count: 0, staff_on_old_name: 3 })).toEqual({
      id: 4,
      name: 'Test Galley',
      staff_count: 0,
      staff_on_old_name: 3,
    });
    expect(renamedDepartmentSchema.safeParse({ id: 4, name: 'Test Galley', staff_count: 0 }).success).toBe(false);
  });
});

describe('the name form', () => {
  it('trims the name', () => {
    expect(departmentFormSchema.parse({ name: '  Test Kitchen  ' })).toEqual({ name: 'Test Kitchen' });
  });

  it('asks for a name when it is empty or only blanks', () => {
    for (const name of ['', '   ']) {
      const result = departmentFormSchema.safeParse({ name });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(MESSAGE_NAME_REQUIRED);
    }
  });

  it('allows exactly 255 characters and refuses 256', () => {
    expect(departmentFormSchema.safeParse({ name: 'a'.repeat(DEPARTMENT_NAME_MAX) }).success).toBe(true);
    const result = departmentFormSchema.safeParse({ name: 'a'.repeat(DEPARTMENT_NAME_MAX + 1) });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(MESSAGE_NAME_TOO_LONG);
  });
});
