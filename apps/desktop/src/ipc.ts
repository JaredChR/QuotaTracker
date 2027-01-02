import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import type { Appearance } from "./generated/Appearance";
import type { AppInfo } from "./generated/AppInfo";
import type { ManualValue } from "./generated/ManualValue";
import type { Overview } from "./generated/Overview";
import type { Preferences } from "./generated/Preferences";
import type { AlertSettings } from "./generated/AlertSettings";
import type { ExportFormat } from "./generated/ExportFormat";
import type { HistoryView } from "./generated/HistoryView";
import type { LimitView } from "./generated/LimitView";
import type { PlanView } from "./generated/PlanView";
import type { SubscriptionView } from "./generated/SubscriptionView";
import type { SignInCode } from "./generated/SignInCode";
import type { SyncResult } from "./generated/SyncResult";
import type { ToolView } from "./generated/ToolView";
import type { UpdateView } from "./generated/UpdateView";

/** What the phone companion is doing. Off until the user turns it on. */
export type PhoneStatus = {
  enabled: boolean;
  pending: string | null;
  connected: boolean;
  shareNames: boolean;
};

export const getAppInfo = () => invoke<AppInfo>("app_info");
export const getPreferences = () => invoke<Appearance>("get_preferences");
export const setPreferences = (preferences: Preferences) =>
  invoke<Appearance>("set_preferences", { preferences });
/** With `account`, on the page of that account. */
export const openDashboard = (account: string | null) =>
  invoke<undefined>("open_dashboard", { account });
/** The account that the popover asked to show, once. */
export const takeAccount = () => invoke<string | null>("take_account");
export const onAccountAsked = (callback: () => void) => listen("account_asked", callback);
export const hidePopover = () => invoke<undefined>("hide_popover");
export const minimizeWindow = () => getCurrentWindow().minimize();
export const toggleMaximized = () => getCurrentWindow().toggleMaximize();
export const closeWindow = () => getCurrentWindow().close();
export const isMaximized = () => getCurrentWindow().isMaximized();
/** Calls back after each change of size. Returns how to stop. */
export const onWindowResized = (callback: () => void) => getCurrentWindow().onResized(callback);
export const getAutostart = () => invoke<boolean>("get_autostart");
export const setAutostart = (enabled: boolean) => invoke<undefined>("set_autostart", { enabled });
export const repairStorage = () => invoke<undefined>("repair_storage");
/** What is already known about new versions. It does not use the network. */
export const getUpdates = () => invoke<UpdateView>("get_updates");
export const setAutomaticUpdates = (enabled: boolean) =>
  invoke<undefined>("set_automatic_updates", { enabled });
export const checkUpdates = () => invoke<UpdateView>("check_updates");
/** Closes the app, installs the version that was found and opens the app again. */
export const installUpdate = () => invoke<undefined>("install_update");
export const onUpdateChanged = (callback: () => void) => listen("update_changed", callback);

export const listOverview = () => invoke<Overview>("list_overview");
/** Calls back each time the overview changes. Returns how to stop. */
export const onOverviewChanged = (callback: () => void) => listen("overview_changed", callback);
export const syncAccount = (id: string) => invoke<SyncResult>("sync_account", { id });
export const setMonitoringPaused = (paused: boolean) =>
  invoke<undefined>("set_monitoring_paused", { paused });

/** Windows asks for the key; it never comes here. Returns the new account. */
export const connectWithKey = (provider: string, alias: string) =>
  invoke<string>("connect_with_key", { provider, alias });
export const replaceKey = (id: string) => invoke<undefined>("replace_key", { id });
/** The browser asks for the account; its session stays with the official CLI. Returns the new account. */
export const connectWithBrowser = (provider: string, alias: string) =>
  invoke<string>("connect_with_browser", { provider, alias });
/** The page that the browser shows asks for a code. Returns how to stop listening. */
export const onSignInCode = (callback: (code: SignInCode) => void) =>
  listen<SignInCode>("sign_in_code", ({ payload }) => {
    callback(payload);
  });
/** For the tools that already have their account on this computer. Returns the new account. */
export const connectLocal = (provider: string, alias: string) =>
  invoke<string>("connect_local", { provider, alias });
/** What connecting Claude would change. It changes nothing. `null` when it is already connected. */
/** The official program that the app runs for a provider. */
export const getTool = (provider: string) => invoke<ToolView>("get_tool", { provider });
export const acceptTool = (provider: string) => invoke<undefined>("accept_tool", { provider });
export const signInAgain = (id: string) => invoke<undefined>("sign_in_again", { id });
export const cancelSignIn = () => invoke<undefined>("cancel_sign_in");
export const addManualAccount = (provider: string, alias: string, values: ManualValue[]) =>
  invoke<string>("add_manual_account", { provider, alias, values });
export const recordManual = (id: string, values: ManualValue[]) =>
  invoke<undefined>("record_manual", { id, values });
export const updateAccount = (id: string, alias: string, paused: boolean) =>
  invoke<undefined>("update_account", { id, alias, paused });
/** With `anyway`, also when the provider session cannot be closed. */
export const deleteAccount = (id: string, anyway: boolean) =>
  invoke<undefined>("delete_account", { id, anyway });
export const getAlertSettings = () => invoke<AlertSettings>("get_alert_settings");
export const setAlertSettings = (settings: AlertSettings) =>
  invoke<undefined>("set_alert_settings", { settings });
/** Marks an alert as seen, or all of them with `null`. They stay in the list. */
export const readAlerts = (id: string | null) => invoke<undefined>("read_alerts", { id });
/** Hides the alerts of the overview. */
export const dismissAlerts = () => invoke<undefined>("dismiss_alerts");

/** The phone companion. `pending` is the 8-digit comparison code of a request, if any. */
export const phoneStatus = () => invoke<PhoneStatus>("phone_status");
export const startPhone = () => invoke<PhoneStatus>("start_phone");
/** Turns it off and revokes the phone session. */
export const stopPhone = () => invoke<PhoneStatus>("stop_phone");
export const decidePhone = (code: string, approve: boolean, shareNames: boolean) =>
  invoke<PhoneStatus>("decide_phone", { code, approve, shareNames });
/** Revokes the approved phone while sharing stays on. */
export const unlinkPhone = () => invoke<PhoneStatus>("unlink_phone");

/** Every limit with a summary of its last 30 days. */
export const listLimits = (account: string) => invoke<LimitView[]>("list_limits", { account });
export const limitHistory = (account: string, window: string) =>
  invoke<HistoryView>("limit_history", { account, window });
/** What the user told about each account. */
export const listPlans = () => invoke<PlanView[]>("list_plans");
export const setSubscription = (id: string, subscription: SubscriptionView | null) =>
  invoke<undefined>("set_subscription", { id, subscription });
/** Writes a file in the Downloads folder and returns its path. */
export const exportHistory = (format: ExportFormat) => invoke<string>("export_history", { format });
