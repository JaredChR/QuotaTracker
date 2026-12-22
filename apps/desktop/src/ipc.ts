import { invoke } from "@tauri-apps/api/core";

import type { AppInfo } from "./generated/AppInfo";

export const getAppInfo = () => invoke<AppInfo>("app_info");
