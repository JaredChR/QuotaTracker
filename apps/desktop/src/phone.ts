import type { PhoneStatus } from "./ipc";

/** How often the page asks while the phone companion is on. */
export const PHONE_POLL_MS = 2_500;

/** Nothing is shared until the user turns it on. */
export const PHONE_OFF: PhoneStatus = {
  enabled: false,
  pending: null,
  connected: false,
  shareNames: false,
};

/** Keeps the page off when a mock or an unexpected answer does not have a status. */
export function normalizePhoneStatus(value: unknown): PhoneStatus {
  if (typeof value !== "object" || value === null) return { ...PHONE_OFF };
  const { enabled, pending, connected, shareNames } = value as Record<string, unknown>;
  if (
    typeof enabled !== "boolean" ||
    typeof connected !== "boolean" ||
    typeof shareNames !== "boolean"
  ) {
    return { ...PHONE_OFF };
  }
  if (pending !== null && typeof pending !== "string") return { ...PHONE_OFF };
  return { enabled, pending, connected, shareNames };
}

/** The public comparison code has eight digits. */
export function isComparisonCode(code: string | null): code is string {
  return code !== null && /^\d{8}$/.test(code);
}
