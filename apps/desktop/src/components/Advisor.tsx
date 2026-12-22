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
import { useProviderName } from "../pages/OverviewPage";
import { formatDuration } from "../time";
import { Choice, FormError } from "./console";

const TASKS = [
  "general",
  "planning",
  "implementation",
  "code_review",
  "debugging",
  "research",
] as const satisfies Task[];

/** Says which account to use now and why. It never switches anything. */
export function Advisor({ overview, now }: { overview: Overview; now: number }) {
  const { t, i18n } = useTranslation();
  const nameOf = useProviderName();
  const [task, setTask] = useState<Task>("general");
  const [group, setGroup] = useState("");
  const [advice, setAdvice] = useState<AdviceView>();
  useEffect(() => {
    let current = true;
    recommend(task, group === "" ? null : group).then(
      (value) => {
        if (current) setAdvice(value);
      },
      () => {
        if (current) setAdvice(undefined);
      },
    );
    return () => {
      current = false;
    };
  }, [task, group, overview]);

  const label = (id: string) => {
    const account = overview.accounts.find((a) => a.id === id);
    return account === undefined ? "" : `${nameOf(account.provider)}/${account.alias}`;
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
  return (
    <>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Choice
          label={t("advisor.task")}
          value={task}
          options={TASKS.map((name) => [name, t(`advisor.tasks.${name}`)])}
          onChange={setTask}
        />
        {(groups.length > 0 || group !== "") && (
          <Choice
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
      {advice !== undefined && (
        <div className="flex flex-col gap-1">
          <p role="status">
            {first === undefined ? (
              t("advisor.nothing")
            ) : (
              <>
                <strong className="break-words text-accent">{label(first.account)}</strong>
                {`: ${facts(first)}. `}
                {advice.reasons.map((reason) => t(`advisor.reasons.${reason}`)).join(" ")}
              </>
            )}
          </p>
          {others.length > 0 && (
            <p className="text-muted">
              {t("advisor.others", {
                list: others.map((o) => `${label(o.account)} (${facts(o)})`).join(" · "),
              })}
            </p>
          )}
          {advice.skipped.length > 0 && (
            <details>
              <summary className="cursor-pointer text-muted">
                {t("advisor.skipped", { count: advice.skipped.length })}
              </summary>
              <ul>
                {advice.skipped.map(({ account, why }) => (
                  <li key={account}>{`${label(account)}: ${t(`advisor.why.${why}`)}`}</li>
                ))}
              </ul>
            </details>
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
