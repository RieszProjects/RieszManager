// Vite replaces @/components/UpdateBanner with this entry in the embedded build.
// The host owns application updates. Avoid importing virtual:pwa-register here.
export function UpdateBanner() {
  return null;
}
