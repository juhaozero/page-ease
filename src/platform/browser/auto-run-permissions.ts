import { browser } from "wxt/browser";

export const AUTO_RUN_ORIGINS = ["http://*/*", "https://*/*"] as const;

export interface AutoRunPermissionRequestResult {
  granted: boolean;
  error?: string;
}

export function manifestDeclaresAutoRunOrigins(manifest: {
  optional_host_permissions?: unknown;
}): boolean {
  const declared = Array.isArray(manifest.optional_host_permissions)
    ? manifest.optional_host_permissions
    : [];
  return AUTO_RUN_ORIGINS.every((origin) => declared.includes(origin));
}

export function hasDeclaredAutoRunOrigins(): boolean {
  try {
    return manifestDeclaresAutoRunOrigins(
      browser.runtime.getManifest() as { optional_host_permissions?: unknown },
    );
  } catch {
    return false;
  }
}

export async function containsAutoRunPermission(): Promise<boolean> {
  try {
    return Boolean(
      await browser.permissions.contains({
        origins: [...AUTO_RUN_ORIGINS],
      }),
    );
  } catch {
    return false;
  }
}

export async function requestAutoRunPermission(): Promise<AutoRunPermissionRequestResult> {
  try {
    const granted = await browser.permissions.request({
      origins: [...AUTO_RUN_ORIGINS],
    });
    return { granted: Boolean(granted) };
  } catch (error) {
    return {
      granted: false,
      error:
        error instanceof Error ? error.message : "Permission request failed.",
    };
  }
}

export async function removeAutoRunPermission(): Promise<boolean> {
  try {
    return Boolean(
      await browser.permissions.remove({
        origins: [...AUTO_RUN_ORIGINS],
      }),
    );
  } catch {
    return false;
  }
}
