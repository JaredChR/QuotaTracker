import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { PlanView } from "../generated/PlanView";
import type { SubscriptionView } from "../generated/SubscriptionView";
import { formatMoney, nextRenewal, parsePrice, priceText } from "../insights";
import { listPlans, setSubscription } from "../ipc";
import { useCommand } from "../overview";
import { DatePicker } from "./Picker";
import { Button, Choice, Field, FIELD, FormError, Row, Status } from "./ui";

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

/** What only the user knows about an account: its plan. */
export function PlanRow({ id, now }: { id: string; now: number }) {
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
    <Row>
      <Plan id={id} subscription={plan.subscription} now={now} />
    </Row>
  );
}

/** What is stored, in one line. The form only appears to change it. */
function Plan({
  id,
  subscription,
  now,
}: {
  id: string;
  subscription: SubscriptionView | null;
  now: number;
}) {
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
  const renewal = stored === null ? null : nextRenewal(stored, now);
  const date = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short" });
  return (
    <div ref={box} role="group" aria-labelledby="plan-title" className="flex flex-col gap-3">
      {editing && (
        <h2 id="plan-title" className="font-semibold">
          {t("plan.title")}
        </h2>
      )}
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
          <div className="min-w-0 flex-1 basis-40">
            <h2 id="plan-title">{t("plan.title")}</h2>
            <p className="text-xs text-muted">
              {stored === null
                ? t("plan.none")
                : [
                    stored.plan,
                    (stored.kind !== "paid" || price === false) && t(`plan.kinds.${stored.kind}`),
                    price,
                    renewal !== null && t("plan.renews", { date: date.format(renewal) }),
                  ]
                    .filter(Boolean)
                    .join(", ")}
            </p>
          </div>
          <Status
            text={
              message === undefined
                ? ""
                : t(message === "saved" ? "settings.saved" : "plan.removed")
            }
            look="good"
          />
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
  const input = (name: keyof typeof text, label: string) => (
    <Field label={label}>
      <input
        className={FIELD}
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
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <DatePicker
          label={t("plan.renewsOn")}
          value={text.renewsOn}
          onChange={(renewsOn) => {
            setText({ ...text, renewsOn });
          }}
        />
      </div>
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
