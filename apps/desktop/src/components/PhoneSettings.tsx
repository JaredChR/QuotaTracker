import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  decidePhone,
  phoneStatus,
  startPhone,
  stopPhone,
  unlinkPhone,
  type PhoneStatus,
} from "../ipc";
import { isComparisonCode, normalizePhoneStatus, PHONE_OFF, PHONE_POLL_MS } from "../phone";
import { ActionRow, Button, FormError, Row, Switch } from "./ui";

/** Asks for the state of the phone companion, and changes it only when the user asks. */
function usePhone() {
  const [status, setStatus] = useState<PhoneStatus>({ ...PHONE_OFF });
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const latest = useRef(0);
  const reading = useRef<number | null>(null);
  const acting = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      latest.current += 1;
      reading.current = null;
    };
  }, []);

  const refresh = useCallback((showFailure: boolean) => {
    if (reading.current !== null || acting.current) return;
    const mine = ++latest.current;
    reading.current = mine;
    void (async () => {
      let value: unknown;
      let ok = true;
      try {
        value = await phoneStatus();
      } catch {
        ok = false;
      }
      if (reading.current === mine) reading.current = null;
      if (!alive.current || mine !== latest.current) return;
      if (ok) {
        setStatus(normalizePhoneStatus(value));
        setLoaded(true);
        setUnknown(false);
      } else if (showFailure) {
        setUnknown(true);
      }
    })();
  }, []);

  useEffect(() => {
    refresh(true);
  }, [refresh]);

  useEffect(() => {
    if (!status.enabled) return;
    const timer = setInterval(() => {
      refresh(false);
    }, PHONE_POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [refresh, status.enabled]);

  const act = useCallback((command: () => Promise<PhoneStatus>) => {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    setFailed(false);
    reading.current = null;
    const mine = ++latest.current;
    void (async () => {
      let value: unknown;
      let ok = true;
      try {
        value = await command();
      } catch {
        ok = false;
      }
      acting.current = false;
      if (!alive.current) return;
      setBusy(false);
      if (mine !== latest.current) return;
      if (ok) {
        setStatus(normalizePhoneStatus(value));
        setLoaded(true);
        setUnknown(false);
      } else {
        setFailed(true);
      }
    })();
  }, []);

  return { status, loaded, busy, failed, unknown, act, refresh };
}

/** Shares the limits with the phone through Tailscale, with a code before the first link. */
function PendingRequest({
  pending,
  busy,
  onDecide,
}: {
  pending: string;
  busy: boolean;
  onDecide: (approve: boolean, shareNames: boolean) => void;
}) {
  const { t } = useTranslation();
  const [shareNames, setShareNames] = useState(false);
  return (
    <div
      role="group"
      aria-labelledby="phone-pending"
      className="flex flex-col gap-2 rounded-md border border-line bg-card p-3"
    >
      <p id="phone-pending">{t("phone.pendingAsk")}</p>
      <p className="font-mono text-2xl tracking-widest select-all">{pending}</p>
      <p className="text-xs text-muted">{t("phone.pendingHelp")}</p>
      <Switch
        label={t("phone.shareNames")}
        note={t("phone.shareNamesHelp")}
        disabled={busy}
        checked={shareNames}
        onChange={setShareNames}
      />
      <ActionRow>
        <Button
          look="primary"
          disabled={busy || !isComparisonCode(pending)}
          onClick={() => {
            onDecide(true, shareNames);
          }}
        >
          {t("phone.approve")}
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            onDecide(false, false);
          }}
        >
          {t("phone.reject")}
        </Button>
      </ActionRow>
    </div>
  );
}

export function PhoneSettings() {
  const { t } = useTranslation();
  const { status, loaded, busy, failed, unknown, act, refresh } = usePhone();
  const { pending } = status;
  const decide = (approve: boolean, shareNames: boolean) => {
    if (pending === null) return;
    act(() => decidePhone(pending, approve, approve && shareNames));
  };
  return (
    <>
      {unknown ? (
        <Row>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p role="status" className="min-w-0 flex-1 basis-52">
              {t("phone.unknown")}
            </p>
            <Button
              disabled={busy}
              onClick={() => {
                refresh(true);
              }}
            >
              {t("phone.retry")}
            </Button>
          </div>
          <FormError text={failed ? t("phone.failed") : undefined} />
        </Row>
      ) : (
        <Row>
          <Switch
            label={t("phone.enable")}
            note={t("phone.enableHelp")}
            disabled={busy || !loaded}
            checked={status.enabled}
            onChange={(enabled) => {
              act(enabled ? startPhone : stopPhone);
            }}
          />
          <FormError text={failed ? t("phone.failed") : undefined} />
        </Row>
      )}
      <Row>
        <div className="flex flex-col gap-3 text-sm">
          <p>{t("phone.readOnly")}</p>
          <p className="text-xs text-muted">{t("phone.privacy")}</p>
          {status.enabled && pending === null && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-1 basis-52 flex-col gap-0.5">
                <p role="status" className={status.connected ? "font-medium" : "text-muted"}>
                  {t(status.connected ? "phone.connected" : "phone.waiting")}
                </p>
                {status.connected && (
                  <p className="text-xs text-muted">
                    {t(status.shareNames ? "phone.namesShared" : "phone.namesHidden")}{" "}
                    {t("phone.changeNames")}
                  </p>
                )}
              </div>
              {status.connected && (
                <Button
                  disabled={busy}
                  onClick={() => {
                    act(unlinkPhone);
                  }}
                >
                  {t("phone.unlink")}
                </Button>
              )}
            </div>
          )}
          {pending !== null && (
            <PendingRequest key={pending} pending={pending} busy={busy} onDecide={decide} />
          )}
        </div>
      </Row>
      <Row>
        <div className="flex flex-col gap-2.5 text-sm">
          <p className="font-semibold">{t("phone.how")}</p>
          <ol className="flex list-decimal flex-col gap-2 pl-5">
            <li>{t("phone.install")}</li>
            <li>{t("phone.enableStep")}</li>
            {status.enabled && (
              <>
                <li className="flex flex-col gap-2">
                  <span>{t("phone.run")}</span>
                  <span className="text-xs text-warn">{t("phone.publicWarning")}</span>
                  <code className="max-w-full overflow-x-auto rounded-md border border-line bg-bg px-3 py-2 font-mono text-xs select-all">
                    {t("phone.command")}
                  </code>
                </li>
                <li>{t("phone.url")}</li>
                <li>{t("phone.open")}</li>
                <li>{t("phone.verify")}</li>
              </>
            )}
          </ol>
        </div>
      </Row>
    </>
  );
}
