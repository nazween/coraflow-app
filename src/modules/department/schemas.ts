/**
 * The payloads of the Departments endpoints (wave D plan section 5.2) and the rule of the name form. The server stays
 * the authority: its own sentences are shown when it refuses a name.
 */
import { z } from 'zod';

/** The longest name the server takes (the column is varchar(255)). */
export const DEPARTMENT_NAME_MAX = 255;

/** A whole number from the server. A number sent as text ("12") is accepted too. */
const count = z.coerce.number().int().min(0);

/** One row of `GET /hr/departments`: staff_count is the number of Active people who carry the name. */
export const departmentSchema = z.object({
  id: z.coerce.number().int().positive(),
  name: z.string(),
  staff_count: count,
});
export type Department = z.infer<typeof departmentSchema>;

export const departmentListSchema = z.array(departmentSchema);

/**
 * The answer of `PATCH /hr/departments/{id}`. `staff_on_old_name` is how many people still carry the old name: a rename
 * changes the list only, never a person's profile.
 */
export const renamedDepartmentSchema = departmentSchema.extend({ staff_on_old_name: count });
export type RenamedDepartment = z.infer<typeof renamedDepartmentSchema>;

export const MESSAGE_NAME_REQUIRED = 'Enter a department name.';
export const MESSAGE_NAME_TOO_LONG = `A department name can have at most ${DEPARTMENT_NAME_MAX} characters.`;
/** Shown under the field when the name is taken, whichever way the server says so (409 on add, 422 on rename). */
export const MESSAGE_NAME_TAKEN = 'That department already exists';

/** The one field of the Add and Rename sheets. The name is trimmed, as the server trims it. */
export const departmentFormSchema = z.object({
  name: z.string().trim().min(1, MESSAGE_NAME_REQUIRED).max(DEPARTMENT_NAME_MAX, MESSAGE_NAME_TOO_LONG),
});
export type DepartmentFormValues = z.infer<typeof departmentFormSchema>;
