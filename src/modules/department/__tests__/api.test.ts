import { ApiError, api } from '@/lib/api';

import {
  addDepartment,
  deleteDepartment,
  fetchDepartments,
  isDuplicateName,
  isInUse,
  renameDepartment,
  staffCountOf,
} from '../api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'patch' | 'delete', jest.Mock>;

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

describe('the calls', () => {
  it('lists the departments and checks the answer', async () => {
    mocked.get.mockResolvedValue({ data: [{ id: 1, name: 'Test Kitchen', staff_count: 3 }], meta: {} });
    const signal = new AbortController().signal;

    const result = await fetchDepartments(signal);

    expect(mocked.get).toHaveBeenCalledWith('/hr/departments', { signal });
    expect(result.data).toEqual([{ id: 1, name: 'Test Kitchen', staff_count: 3 }]);
  });

  it('refuses a list that is not the contract (a screen never sees it)', async () => {
    mocked.get.mockResolvedValue({ data: [{ id: 1, staff_count: 3 }], meta: {} });
    await expect(fetchDepartments()).rejects.toThrow();
    mocked.get.mockResolvedValue({ data: null, meta: {} });
    await expect(fetchDepartments()).rejects.toThrow();
  });

  it('adds a department with its name only', async () => {
    mocked.post.mockResolvedValue({ data: { id: 9, name: 'Test Galley', staff_count: 0 }, meta: {} });

    await expect(addDepartment('Test Galley')).resolves.toEqual({ id: 9, name: 'Test Galley', staff_count: 0 });
    expect(mocked.post).toHaveBeenCalledWith('/hr/departments', { name: 'Test Galley' });
  });

  it('renames by id and reads how many people are still on the old name', async () => {
    mocked.patch.mockResolvedValue({ data: { id: 9, name: 'Test Pantry', staff_count: 0, staff_on_old_name: 2 }, meta: {} });

    await expect(renameDepartment(9, 'Test Pantry')).resolves.toMatchObject({ staff_on_old_name: 2 });
    expect(mocked.patch).toHaveBeenCalledWith('/hr/departments/9', { name: 'Test Pantry' });
  });

  it('deletes without force by default, and with ?force=true when asked', async () => {
    mocked.delete.mockResolvedValue({ data: null, meta: {} });

    await deleteDepartment(9);
    expect(mocked.delete).toHaveBeenLastCalledWith('/hr/departments/9', {});

    await deleteDepartment(9, { force: true });
    expect(mocked.delete).toHaveBeenLastCalledWith('/hr/departments/9', { query: { force: 'true' } });

    await deleteDepartment(9, { force: false });
    expect(mocked.delete).toHaveBeenLastCalledWith('/hr/departments/9', {});
  });

  it('never passes an idempotency key of its own (every write gets a new one, so the forced repeat is not a replay)', async () => {
    mocked.post.mockResolvedValue({ data: { id: 1, name: 'A', staff_count: 0 }, meta: {} });
    mocked.delete.mockResolvedValue({ data: null, meta: {} });
    await addDepartment('A');
    await deleteDepartment(1, { force: true });
    expect(JSON.stringify([...mocked.post.mock.calls, ...mocked.delete.mock.calls])).not.toContain('idempotencyKey');
  });
});

describe('what an error means', () => {
  const duplicateOnAdd = new ApiError({ status: 409, code: 'conflict', message: 'Exists.', reason: 'duplicate' });
  const duplicateOnRename = new ApiError({
    status: 422,
    code: 'validation_failed',
    message: 'Exists.',
    reason: 'duplicate',
    fields: { name: ['Exists.'] },
  });
  const inUse = new ApiError({ status: 409, code: 'conflict', message: 'People.', reason: 'in_use', extra: { staff_count: 4 } });

  it('knows a taken name from the 409 of an add and the 422 of a rename', () => {
    expect(isDuplicateName(duplicateOnAdd)).toBe(true);
    expect(isDuplicateName(duplicateOnRename)).toBe(true);
    expect(isDuplicateName(inUse)).toBe(false);
    expect(isDuplicateName(new ApiError({ status: 422, code: 'validation_failed', message: 'x', fields: { name: ['x'] } }))).toBe(false);
    expect(isDuplicateName(new Error('duplicate'))).toBe(false);
    expect(isDuplicateName(null)).toBe(false);
  });

  it('knows a delete that people block, and reads the count the server gave', () => {
    expect(isInUse(inUse)).toBe(true);
    expect(isInUse(duplicateOnAdd)).toBe(false);
    expect(isInUse(new ApiError({ status: 500, code: 'server_error', message: 'x', reason: 'in_use' }))).toBe(false);
    expect(staffCountOf(inUse)).toBe(4);
  });

  it('answers null when the count is missing or not a number', () => {
    const without = new ApiError({ status: 409, code: 'conflict', message: 'x', reason: 'in_use' });
    const text = new ApiError({ status: 409, code: 'conflict', message: 'x', reason: 'in_use', extra: { staff_count: '7' } });
    const blank = new ApiError({ status: 409, code: 'conflict', message: 'x', reason: 'in_use', extra: { staff_count: '' } });
    const nothing = new ApiError({ status: 409, code: 'conflict', message: 'x', reason: 'in_use', extra: { staff_count: null } });
    const negative = new ApiError({ status: 409, code: 'conflict', message: 'x', reason: 'in_use', extra: { staff_count: -2 } });
    expect(staffCountOf(without)).toBeNull();
    expect(staffCountOf(text)).toBe(7);
    expect(staffCountOf(blank)).toBeNull();
    expect(staffCountOf(nothing)).toBeNull();
    expect(staffCountOf(negative)).toBeNull();
    expect(staffCountOf(new Error('x'))).toBeNull();
  });
});
