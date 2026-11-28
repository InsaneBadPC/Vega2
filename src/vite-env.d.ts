/// <reference types="vite/client" />

declare module "@capacitor/cli" {
  export interface CapacitorConfig {
    appId?: string;
    appName?: string;
    webDir?: string;
    server?: Record<string, unknown>;
    android?: Record<string, unknown>;
    [key: string]: unknown;
  }
}
