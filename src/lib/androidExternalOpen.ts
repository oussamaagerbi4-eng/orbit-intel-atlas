import { registerPlugin } from "@capacitor/core";

export interface AndroidExternalOpenResult {
  status?: string;
}

interface ExternalOpenPlugin {
  openFile(options: {
    filename: string;
    data: string;
    mimeType: string;
    preferredPackage?: string;
  }): Promise<AndroidExternalOpenResult>;
}

// Registered dynamically on native only (see externalOpen.ts) so the web
// bundle never loads the bridge for this local Capacitor plugin.
const ExternalOpen = registerPlugin<ExternalOpenPlugin>("ExternalOpen");

export function openFileOnAndroid(options: {
  filename: string;
  data: string;
  mimeType: string;
  preferredPackage?: string;
}): Promise<AndroidExternalOpenResult> {
  return ExternalOpen.openFile(options);
}
