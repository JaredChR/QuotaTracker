import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { PlanView } from "../generated/PlanView";
import type { SubscriptionView } from "../generated/SubscriptionView";
import { formatMoney, parsePrice, priceText } from "../insights";
import { listPlans, setAccountRule, setSubscription } from "../ipc";
import { useCommand } from "../overview";
import { Button, Choice, FIELD, Field, FormError, Section } from "./ui";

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
        <Plan id={id} subscription={plan.subscription} />
      </Section>
    </>
  );
}

/** What is stored, in one line. The form only appears to change it. */
function Plan({ id, subscription }: { id: string; subscription: SubscriptionView | null }) {
  const { t, i18n } = useTranslation();
  const [stored, setStored] = useState(subscription);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<"saved" | "removed">();
  const box = useRef<HTMLDivElement>(null);
  const edited = useRef(false);
  // The button that was pressed disappears, so the focus goes to what replaces it.
  useEffect(() => {
    if (editing) box.current?.querySelector("input")?.focus();
    else if (edited.current) box.current?.querySelector("button")?.focus();
    edited.current = editing;
  }, [editing]);
  const price =
    stored !== null &&
    stored.priceMinor !== null &&
    stored.currency !== null &&
    t(`plan.each.${stored.billing}`, {
      price: formatMoney(stored.priceMinor, stored.currency, i18n.language),
    });
  return (
    <div ref={box}>
      {editing ? (
        <PlanForm
          id={id}
          subscription={stored}
          onDone={(next) => {
            setStored(next);
            setMessage(next === null ? "removed" : "saved");
            setEditing(false);
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className={`mr-auto ${stored === null ? "text-muted" : ""}`}>
            {stored === null
              ? t("plan.none")
              : [stored.plan, t(`plan.kinds.${stored.kind}`), price].filter(Boolean).join(", ")}
          </p>
          <span role="status" className="text-muted">
            {message === "saved" && t("settings.saved")}
            {message === "removed" && t("plan.removed")}
          </span>
          <Button
            onClick={() => {
              setMessage(undefined);
              setEditing(true);
            }}
          >
            {t(stored === null ? "plan.add" : "plan.edit")}
          </Button>
        </div>
      )}
    </div>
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
      className="flex flex-col gap-3.5"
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
          className={FIELD}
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

function PlanForm({
  id,
  subscription,
  onDone,
}: {
  id: string;
  subscription: SubscriptionView | null;
  onDone: (stored: SubscriptionView | null) => void;
}) {
  const { t } = useTranslation();
  const { busy, error, run } = useCommand();
  const start = subscription ?? EMPTY;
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
  const [badPrice, setBadPrice] = useState(false);
  const input = (name: keyof typeof text, label: string, type = "text") => (
    <Field label={label}>
      <input
        className={FIELD}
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
      setBadPrice(true);
      return;
    }
    setBadPrice(false);
    const next = {
      plan: text.plan.trim() === "" ? null : text.plan,
      kind,
      priceMinor: price,
      currency: price === null ? null : currency,
      billing,
      renewsOn: text.renewsOn === "" ? null : text.renewsOn,
    };
    run(
      () => setSubscription(id, next),
      () => {
        onDone(next);
      },
    );
  };
  return (
    <form
      className="flex flex-col gap-3.5"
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
      {input("price", t("plan.price"))}
      {input("currency", t("plan.currency"))}
      <Choice
        label={t("plan.billing")}
        value={billing}
        options={BILLINGS.map((b) => [b, t(`plan.billings.${b}`)])}
        onChange={setBilling}
      />
      {input("renewsOn", t("plan.renewsOn"), "date")}
      <FormError text={badPrice ? t("plan.badPrice") : error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {t("plan.save")}
        </Button>
        {subscription !== null && (
          <Button
            disabled={busy}
            onClick={() => {
              run(
                () => setSubscription(id, null),
                () => {
                  onDone(null);
                },
              );
            }}
          >
            {t("plan.remove")}
          </Button>
        )}
      </div>
    </form>
  );
}
