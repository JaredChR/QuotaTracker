import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { PlanView } from "../generated/PlanView";
import type { SubscriptionView } from "../generated/SubscriptionView";
import { parsePrice, priceText } from "../insights";
import { listPlans, setAccountRule, setSubscription } from "../ipc";
import { useCommand } from "../overview";
import { Button, Choice, Field, FormError, INPUT, Section } from "./console";

const KINDS = ["paid", "free", "student"] as const;
const BILLINGS = ["monthly", "yearly"] as const;
const EMPTY: SubscriptionView = {
  plan: null,
  kind: "paid",
  priceMinor: null,
  currency: null,
  billing: "monthly",
  renewsOn: null,
};

/** What only the user knows about an account: its plan and how to use it. */
export function PlanSections({ id }: { id: string }) {
  const { t } = useTranslation();
  const [plan, setPlan] = useState<PlanView>();
  useEffect(() => {
    let current = true;
    listPlans().then(
      (plans) => {
        if (current) setPlan(plans.find(({ account }) => account === id));
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [id]);
  if (plan === undefined) return null;
  return (
    <>
      <Section title={t("rule.title")}>
        <RuleForm plan={plan} />
      </Section>
      <Section title={t("plan.title")}>
        <PlanForm id={id} subscription={plan.subscription} />
      </Section>
    </>
  );
}

function RuleForm({ plan }: { plan: PlanView }) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  const [reserve, setReserve] = useState(String(plan.reserve));
  const [priority, setPriority] = useState(String(plan.priority));
  const [saved, setSaved] = useState(false);
  const valid = /^\d{1,3}$/.test(reserve.trim()) && Number(reserve) <= 100;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        setSaved(false);
        run(
          () => setAccountRule(plan.account, Number(reserve), Number(priority)),
          () => {
            setSaved(true);
          },
        );
      }}
    >
      <p className="max-w-prose text-muted">{t("rule.help")}</p>
      <Field label={t("rule.reserve")}>
        <input
          className={`${INPUT} w-20`}
          inputMode="numeric"
          aria-invalid={!valid}
          value={reserve}
          onChange={(event) => {
            setReserve(event.target.value);
          }}
        />
      </Field>
      <Choice
        label={t("rule.priority")}
        value={priority}
        options={(["1", "2", "3"] as const).map((level) => [level, t(`rule.priorities.${level}`)])}
        onChange={setPriority}
      />
      <FormError text={valid ? error : t("error.invalid_percent")} />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy || !valid}>
          {t("plan.save")}
        </Button>
        <span role="status" className="text-muted">
          {saved && t("settings.saved")}
        </span>
      </div>
    </form>
  );
}

function PlanForm({ id, subscription }: { id: string; subscription: SubscriptionView | null }) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  const start = subscription ?? EMPTY;
  const [stored, setStored] = useState(subscription !== null);
  const [kind, setKind] = useState(start.kind);
  const [billing, setBilling] = useState(start.billing);
  const [text, setText] = useState({
    plan: start.plan ?? "",
    price:
      start.priceMinor === null || start.currency === null
        ? ""
        : priceText(start.priceMinor, start.currency),
    currency: start.currency ?? "USD",
    renewsOn: start.renewsOn ?? "",
  });
  const [message, setMessage] = useState<"saved" | "removed" | "badPrice">();
  const input = (name: keyof typeof text, label: string, type = "text", more = "") => (
    <Field label={label}>
      <input
        className={`${INPUT} ${more}`}
        type={type}
        maxLength={60}
        value={text[name]}
        onChange={(event) => {
          setText({ ...text, [name]: event.target.value });
        }}
      />
    </Field>
  );
  const save = () => {
    const currency = text.currency.trim().toUpperCase();
    const price = text.price.trim() === "" ? null : parsePrice(text.price, currency);
    if (price === undefined) {
      setMessage("badPrice");
      return;
    }
    setMessage(undefined);
    run(
      () =>
        setSubscription(id, {
          plan: text.plan.trim() === "" ? null : text.plan,
          kind,
          priceMinor: price,
          currency: price === null ? null : currency,
          billing,
          renewsOn: text.renewsOn === "" ? null : text.renewsOn,
        }),
      () => {
        setStored(true);
        setMessage("saved");
      },
    );
  };
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <p className="max-w-prose text-muted">{t("plan.help")}</p>
      {input("plan", t("plan.name"))}
      <Choice
        label={t("plan.kind")}
        value={kind}
        options={KINDS.map((k) => [k, t(`plan.kinds.${k}`)])}
        onChange={setKind}
      />
      {input("price", t("plan.price"), "text", "w-28")}
      {input("currency", t("plan.currency"), "text", "w-20")}
      <Choice
        label={t("plan.billing")}
        value={billing}
        options={BILLINGS.map((b) => [b, t(`plan.billings.${b}`)])}
        onChange={setBilling}
      />
      {input("renewsOn", t("plan.renewsOn"), "date")}
      <FormError text={message === "badPrice" ? t("plan.badPrice") : error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {t("plan.save")}
        </Button>
        {stored && (
          <Button
            disabled={busy}
            onClick={() => {
              run(
                () => setSubscription(id, null),
                () => {
                  setStored(false);
                  setText({ plan: "", price: "", currency: "USD", renewsOn: "" });
                  setMessage("removed");
                },
              );
            }}
          >
            {t("plan.remove")}
          </Button>
        )}
        <span role="status" className="text-muted">
          {message === "saved" && t("settings.saved")}
          {message === "removed" && t("plan.removed")}
        </span>
      </div>
    </form>
  );
}
