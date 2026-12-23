import { useTranslation } from "react-i18next";

import { type Status, statusOf } from "../model";

const COLOR: Record<Status, string> = {
  available: "text-text",
  low: "text-warn",
  exhausted: "text-muted",
  unknown: "text-muted",
};
const OPEN = "M2 15C10 4 17 2 24 2s14 2 22 13C38 26 31 28 24 28S10 26 2 15Z";
const SHAPE: Record<Status, string> = {
  available: OPEN,
  low: "M3 14H45C38 26 31 28 24 28S10 26 3 14Z",
  exhausted: "M3 11C10 21 17 23 24 23s14-2 21-12",
  unknown: OPEN,
};

/**
 * The eye of the logo, one for each account: open with quota left, half closed when little is left, closed
 * when it is used up, and dashed when nobody knows. It never stands for a percentage.
 */
export function Eye({ left }: { left: number | null }) {
  const { t } = useTranslation();
  const status = statusOf(left);
  return (
    <svg
      viewBox="0 0 48 30"
      role="img"
      aria-label={t(`status.${status}`)}
      className={`h-3.75 w-6 shrink-0 ${COLOR[status]}`}
    >
      <path
        d={SHAPE[status]}
        fill="none"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinejoin="round"
        strokeLinecap="round"
        strokeDasharray={status === "unknown" ? "5 6.5" : undefined}
      />
      {status === "available" && <circle cx="24" cy="15" r="7.5" className="fill-iris" />}
      {status === "low" && <path d="M16.5 14a7.5 7.5 0 0 0 15 0Z" fill="currentColor" />}
    </svg>
  );
}
