import { invoke } from "@tauri-apps/api/core";

import type { Appearance } from "./generated/Appearance";
import type { AppInfo } from "./generated/AppInfo";
import type { Preferences } from "./generated/Preferences";

export const getAppInfo = () => invoke<AppInfo>("app_info");
export const getPreferences = () => invoke<Appearance>("get_preferences");
export const setPreferences = (preferences: Preferences) =>
  invoke<Appearance>("set_preferences", { preferences });
export const openDashboard = () => invoke<undefined>("open_dashboard");
export const hidePopover = () => invoke<undefined>("hide_popover");
