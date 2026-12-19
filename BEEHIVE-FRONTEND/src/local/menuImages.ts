// ============================================================================
// Menu photos are inlined into the JS bundle as data URLs (Vite `?inline`).
// This removes 52 separate network requests from the service-worker precache,
// making first-time offline installation much faster and more reliable on
// slow or high-latency connections. Records still store paths like
// `/menu-images/<item-id>.webp`; `resolveImageUrl()` maps them to the inlined
// data URLs.
// ============================================================================

let modules: Record<string, string> = {};
try {
  // Replaced at build time by Vite with a map of { filePath: dataUrl }.
  modules = import.meta.glob('../assets/menu-webp/*.webp', {
    eager: true,
    query: '?inline',
    import: 'default',
  }) as Record<string, string>;
} catch {
  // Non-Vite runtime (e.g. Node test scripts) — no inlined images available.
  modules = {};
}

const menuImageMap: Record<string, string> = {};
for (const [filePath, dataUrl] of Object.entries(modules)) {
  const file = filePath.split('/').pop() || '';
  const id = file.replace(/\.webp$/i, '');
  menuImageMap[`/menu-images/${id}.webp`] = dataUrl;
}

export function getInlinedMenuImage(path: string): string | undefined {
  return menuImageMap[path];
}

export const inlinedMenuImageCount = Object.keys(menuImageMap).length;
