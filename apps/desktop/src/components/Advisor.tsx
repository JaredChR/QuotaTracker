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
import { ProviderLogo } from "./ProviderLogo";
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

  const find = (id: string) => overview.accounts.find((a) => a.id === id);
  const label = (id: string) => {
    const account = find(id);
    return account === undefined ? "" : `${nameOf(account.provider)} · ${account.alias}`;
  };
  const leftText = (left: number) =>
    left < 1 ? t("quota.almostNone") : t("quota.left", { percent: Math.floor(left) });
  const resetText = ({ resetsAt }: ChoiceView) =>
    resetsAt !== null &&
    resetsAt > now &&
    t("reset.in", { duration: formatDuration(resetsAt - now, i18n.language) });
  const facts = (choice: ChoiceView) =>
    [choice.left !== null && leftText(choice.left), resetText(choice)].filter(Boolean).join(", ");
  const [first, ...others] = advice?.best ?? [];
  const best = first && find(first.account);
  const groups = advice?.groups ?? [];
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-accent/30 bg-hero px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="text-[15px] font-semibold">{t("advisor.title")}</h2>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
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
      </div>
      {/* The space is kept while the answer comes, so that nothing jumps. */}
      <div role="status" className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-3">
        {advice !== undefined &&
          (first === undefined || best === undefined ? (
            <p>{t("advisor.nothing")}</p>
          ) : (
            <>
              <ProviderLogo provider={best.provider} size="large" />
              <div className="min-w-0 flex-[1_1_220px]">
                <p className="font-display text-[22px] leading-tight font-semibold break-words">
                  {best.alias}
                </p>
                <p className="text-muted">{nameOf(best.provider)}</p>
                {advice.reasons.length > 0 && (
                  <p className="mt-1">
                    {advice.reasons.map((reason) => t(`advisor.reasons.${reason}`)).join(" ")}
                  </p>
                )}
              </div>
              <div className="sm:text-right">
                {first.left !== null && (
                  <p className="font-display text-[32px] leading-none font-semibold text-accent">
                    {leftText(first.left)}
                  </p>
                )}
                <p className="mt-1 text-muted">{resetText(first)}</p>
              </div>
            </>
          ))}
      </div>
      {advice !== undefined && (others.length > 0 || advice.skipped.length > 0) && (
        <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-accent/20 pt-2.5 text-[13px] text-muted">
          {others.length > 0 && (
            <p>
              {t("advisor.others", {
                list: others.map((o) => `${label(o.account)} (${facts(o)})`).join(", "),
              })}
            </p>
          )}
          {advice.skipped.length > 0 && (
            <details>
              <summary className="cursor-pointer">
                {t("advisor.skipped", { count: advice.skipped.length })}
              </summary>
              <ul className="mt-1">
                {advice.skipped.map(({ account, why }) => (
                  <li key={account}>{`${label(account)}: ${t(`advisor.why.${why}`)}`}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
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
