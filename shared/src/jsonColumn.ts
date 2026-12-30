import { customType } from "drizzle-orm/mysql-core";

// A JSON column read back as a value: MariaDB stores JSON as text, so the
// driver returns a string that drizzle's json() would leave unparsed.
export const jsonValue = <T>(name: string) =>
  customType<{ data: T; driverData: string }>({
    dataType: () => "json",
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (value) => (typeof value === "string" ? (JSON.parse(value) as T) : (value as T)),
  })(name);
