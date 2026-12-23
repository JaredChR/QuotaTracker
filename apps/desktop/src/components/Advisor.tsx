import { Star } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AdviceView } from "../generated/AdviceView";
import type { ChoiceView } from "../generated/ChoiceView";
import type { Overview } from "../generated/Overview";
import type { Preference } from "../generated/Preference";
import type { Task } from "../generated/Task";
import { getAdvisor, recommend, setAdvisor } from "../ipc";
import { PROVIDERS, providerName } from "../model";
import { useCommand } from "../overview";
import { formatDuration } from "../time";
import { AccountTable } from "./AccountTable";
import { useProviderName } from "./quota";
import { Choice, FormError } from "./ui";

const TASKS = [
  "general",
  "planning",
  "implementation",
  "code_review",
  "debugging",
  "research",
] as const satisfies Task[];

/** Every account, with the one to use now on top and why. It never switches anything. */
export function AdvisedAccounts({
  overview,
  now,
  onOpen,
}: {
  overview: Overview;
  now: number;
  onOpen: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const nameOf = useProviderName();
  const [task, setTask] = useState<Task>("general");
  const [group, setGroup] = useState("");
  /** `undefined` before the first answer and `null` after a failure. */
  const [advice, setAdvice] = useState<AdviceView | null>();
  useEffect(() => {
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

  const label = (id: string) => {
    const account = overview.accounts.find((a) => a.id === id);
    return account === undefined ? "" : `${nameOf(account.provider)} ${account.alias}`;
  };
  const facts = ({ left, resetsAt }: ChoiceView) =>
    [
      left !== null &&
        (left < 1 ? t("quota.almostNone") : t("quota.left", { percent: Math.floor(left) })),
      resetsAt !== null &&
        resetsAt > now &&
        t("reset.in", { duration: formatDuration(resetsAt - now, i18n.language) }),
    ]
      .filter(Boolean)
      .join(", ");
  const [first, ...others] = advice?.best ?? [];
  const groups = advice?.groups ?? [];
  const reasons = (advice?.reasons ?? []).map((reason) => t(`advisor.reasons.${reason}`)).join(" ");
  const skipped = advice?.skipped ?? [];
  const more = others.length > 0 || skipped.length > 0;
  const header = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <Star aria-hidden="true" size={13} className="-mr-2 fill-current" />
      <Choice
        inline
        label={t("advisor.task")}
        value={task}
        options={TASKS.map((name) => [name, t(`advisor.tasks.${name}`)])}
        onChange={setTask}
      />
      {(groups.length > 0 || group !== "") && (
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
      {(reasons !== "" || more) && (
        <div
          className={`flex flex-wrap gap-x-4 gap-y-1 text-xs font-normal text-muted ${reasons === "" ? "ml-auto has-open:basis-full" : "basis-full pl-5"}`}
        >
          {reasons !== "" && <p className="min-w-0 flex-1 basis-60">{reasons}</p>}
          {more && (
            <details className="open:basis-full">
              <summary className="cursor-pointer hover:text-text">
                {t(first === undefined ? "advisor.whyNone" : "advisor.more")}
              </summary>
              <ul className="mt-1.5 mb-1 flex flex-col gap-1">
                {others.map((other) => (
                  <li key={other.account}>
                    <span className="text-text">{label(other.account)}</span>
                    {`, ${facts(other)}`}
                  </li>
                ))}
                {skipped.map(({ account, why }) => (
                  <li key={account}>
                    {t("advisor.skipped", {
                      account: label(account),
                      why: t(`advisor.why.${why}`),
                    })}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
  return (
    <>
      <AccountTable
        accounts={overview.accounts}
        now={now}
        onOpen={onOpen}
        best={{
          header,
          id: first?.account,
          empty: advice === undefined ? undefined : t("advisor.nothing"),
        }}
      />
      <p role="status" className="sr-only">
        {first !== undefined && t("advisor.use", { account: label(first.account) })}
      </p>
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
