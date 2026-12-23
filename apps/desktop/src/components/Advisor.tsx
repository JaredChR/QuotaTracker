import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AccountView } from "../generated/AccountView";
import type { AdviceView } from "../generated/AdviceView";
import type { ChoiceView } from "../generated/ChoiceView";
import type { Overview } from "../generated/Overview";
import type { Preference } from "../generated/Preference";
import type { Task } from "../generated/Task";
import { getAdvisor, recommend, setAdvisor } from "../ipc";
import { PROVIDERS, nextBack, providerName, statusOf } from "../model";
import { useCommand } from "../overview";
import { formatDuration, formatMoment } from "../time";
import { useLimitName } from "./quota";
import { Choice, FormError } from "./ui";

const TASKS = [
  "general",
  "planning",
  "implementation",
  "code_review",
  "debugging",
  "research",
] as const satisfies Task[];

/** The account to use now, and what the user can choose about it. */
export function useAdvisor(overview: Overview | undefined) {
  const [task, setTask] = useState<Task>("general");
  const [group, setGroup] = useState("");
  /** `undefined` before the first answer and `null` after a failure. */
  const [advice, setAdvice] = useState<AdviceView | null>();
  useEffect(() => {
    if (overview === undefined) return;
    let current = true;
    recommend(task, group === "" ? null : group).then(
      (value) => {
        if (current) setAdvice(value);
      },
      () => {
        if (current) setAdvice(null);
      },
    );
    return () => {
      current = false;
    };
  }, [task, group, overview]);
  return { advice, task, setTask, group, setGroup };
}
type Advisor = ReturnType<typeof useAdvisor>;

function labels(accounts: AccountView[]): (id: string) => string {
  return (id) => {
    const account = accounts.find((a) => a.id === id);
    // The name of any other provider is part of the alias.
    return [account && providerName(account.provider), account?.alias].filter(Boolean).join(" ");
  };
}

function useFacts(now: number): (choice: ChoiceView) => string {
  const { t, i18n } = useTranslation();
  return ({ left, resetsAt }) =>
    [
      left !== null &&
        (left < 1 ? t("quota.almostNone") : t("quota.left", { percent: Math.floor(left) })),
      resetsAt !== null &&
        resetsAt > now &&
        t("reset.in", { duration: formatDuration(resetsAt - now, i18n.language) }),
    ]
      .filter(Boolean)
      .join(", ");
}

/** What the user opened the app for, in a title and a line. `undefined` until it is known. */
export function useAnswer(
  accounts: AccountView[],
  { advice, group }: Advisor,
  now: number,
): { title: string; note: string } | undefined {
  const { t, i18n } = useTranslation();
  const labelOf = labels(accounts);
  const limitOf = useLimitName();
  const factsOf = useFacts(now);
  if (advice === undefined) return undefined;

  const next = nextBack(accounts, now);
  const at = next?.summary.resetsAt ?? null;
  const back =
    next === undefined || at === null
      ? undefined
      : {
          account: labelOf(next.id),
          duration: formatDuration(at - now, i18n.language),
          moment: formatMoment(at, now, i18n.language),
        };
  const later = back === undefined ? "" : t("answer.next", back);
  if (advice === null) return { title: t("nav.overview"), note: later };

  const [first] = advice.best;
  const account = accounts.find(({ id }) => id === first?.account);
  if (first !== undefined && account !== undefined) {
    // With a model, the limit that decides is another one, and the advice does not name it.
    const limit =
      group === "" ? account.windows.find(({ id }) => id === account.summary.window) : undefined;
    const facts = [limit && limitOf(limit), factsOf(first)].filter(Boolean).join(": ");
    const old =
      account.freshness === "stale" && account.observedAt !== null
        ? `, ${t("fresh.stale", { age: formatDuration(now - account.observedAt, i18n.language) })}`
        : "";
    return {
      title: t(statusOf(first.left) === "low" ? "answer.low" : "answer.use", {
        account: labelOf(account.id),
      }),
      note: facts === "" ? "" : `${facts}${old}.`,
    };
  }
  const [reserved, ...more] = advice.skipped.filter(({ why }) => why === "reserved");
  if (reserved !== undefined)
    return {
      title:
        more.length > 0
          ? t("answer.reserves")
          : t("answer.reserve", { account: labelOf(reserved.account) }),
      note: later,
    };
  if (back !== undefined) return { title: t("answer.wait", back), note: t("answer.back", back) };
  return { title: t("answer.nothing"), note: "" };
}

/** Why that account and not another one, and what to change about it. It never switches anything. */
export function Why({
  accounts,
  advisor: { advice, task, setTask, group, setGroup },
  now,
}: {
  accounts: AccountView[];
  advisor: Advisor;
  now: number;
}) {
  const { t } = useTranslation();
  const labelOf = labels(accounts);
  const factsOf = useFacts(now);
  /** Without a preferred provider, every task has the same answer. */
  const [tasks, setTasks] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    getAdvisor().then(
      (preferences) => {
        setTasks(preferences.length > 0);
      },
      () => undefined,
    );
  }, []);
  if (advice == null) return null;
  const { best, reasons, skipped, groups } = advice;
  const others = best.slice(1);
  const models = groups.length > 0 || group !== "";
  if (reasons.length + others.length + skipped.length === 0 && !models && !tasks) return null;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        className="cursor-pointer text-text underline decoration-line-strong underline-offset-3 hover:decoration-text"
        onClick={() => {
          setOpen(!open);
        }}
      >
        {t("answer.why")}
      </button>
      {open && (
        <div className="mt-3 mb-1 flex flex-col gap-3 border-l-2 border-line pl-4 text-[13px]">
          {reasons.length > 0 && (
            <p className="text-text">
              {reasons.map((reason) => t(`advisor.reasons.${reason}`)).join(" ")}
            </p>
          )}
          {others.length + skipped.length > 0 && (
            <ul className="flex flex-col gap-1">
              {others.map((other) => (
                <li key={other.account}>
                  <span className="text-text">{labelOf(other.account)}</span>
                  {`, ${factsOf(other)}`}
                </li>
              ))}
              {skipped.map(({ account, why }) => (
                <li key={account}>
                  {t("advisor.skipped", {
                    account: labelOf(account),
                    why: t(`advisor.why.${why}`),
                  })}
                </li>
              ))}
            </ul>
          )}
          {(tasks || models) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {tasks && (
                <Choice
                  inline
                  label={t("advisor.task")}
                  value={task}
                  options={TASKS.map((name) => [name, t(`advisor.tasks.${name}`)])}
                  onChange={setTask}
                />
              )}
              {models && (
                <Choice
                  inline
                  label={t("advisor.model")}
                  value={group}
                  options={[
                    ["", t("advisor.anyModel")],
                    ...[...new Set([...groups, group])]
                      .filter((name) => name !== "")
                      .map((name): [string, string] => [name, name]),
                  ]}
                  onChange={setGroup}
                />
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** The provider that the user prefers for each task. */
export function AdvisorSettings() {
  const { t } = useTranslation();
  const { error, run } = useCommand();
  const [preferences, setPreferences] = useState<Preference[]>();
  useEffect(() => {
    getAdvisor().then(setPreferences, () => undefined);
  }, []);
  if (preferences === undefined) return null;
  return (
    <>
      <p className="max-w-prose text-muted">{t("advisor.help")}</p>
      {TASKS.map((task) => (
        <Choice
          key={task}
          label={t(`advisor.tasks.${task}`)}
          value={preferences.find((p) => p.task === task)?.provider ?? ""}
          options={[
            ["", t("advisor.noPreference")],
            ...PROVIDERS.map((id): [string, string] => [id, providerName(id) ?? id]),
          ]}
          onChange={(provider) => {
            const rest = preferences.filter((p) => p.task !== task);
            const next = provider === "" ? rest : [...rest, { task, provider }];
            run(
              () => setAdvisor(next),
              () => {
                setPreferences(next);
              },
            );
          }}
        />
      ))}
      <FormError text={error} />
    </>
  );
}
