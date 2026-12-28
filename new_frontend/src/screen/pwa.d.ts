// Type the optional PWA update hook imported by the shared UpdateBanner.
declare module "virtual:pwa-register" {
  export function registerSW(options: {
    immediate: boolean;
    onNeedRefresh(): void;
    onRegisteredSW(url: string, registration?: ServiceWorkerRegistration): void;
  }): (reload?: boolean) => Promise<void>;
}
