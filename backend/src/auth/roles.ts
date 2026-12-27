// Apart from membership.ts, which needs the database, so validation.ts loads without it.
export const ROLES = ["owner", "barista", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const WRITE_ROLES: readonly Role[] = ["owner", "barista"];

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}
