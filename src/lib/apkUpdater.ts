export const APP_VERSION = "2.0.0";
export const DEFAULT_GITHUB_REPO = "InsaneBadPC/Vega2";

export type ApkReleaseInfo = {
  tagName: string;
  version: string;
  name: string;
  apkUrl: string;
  apkName: string;
  apkSizeBytes: number;
  publishedAt: string;
  notes: string;
  htmlUrl: string;
};

export type ApkUpdateCheckResult = {
  status: "up-to-date" | "update-available" | "no-apk-asset" | "error";
  currentVersion: string;
  latest?: ApkReleaseInfo;
  message: string;
};

type GitHubAssetLike = {
  name?: string;
  browser_download_url?: string;
  size?: number;
};

type GitHubReleaseLike = {
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  html_url?: string;
  assets?: GitHubAssetLike[];
};

/**
 * Normalizes tags like "v1.2.15", "1.2.15-apk", or "build-42" into comparable numeric tuples.
 */
export function parseVersionTuple(raw: string): number[] {
  const cleaned = raw.trim().replace(/^v/i, "");
  const nums = cleaned.match(/\d+/g);
  if (!nums || nums.length === 0) return [0];
  return nums.slice(0, 4).map((n) => Number.parseInt(n, 10) || 0);
}

/**
 * Returns >0 if `a` is newer than `b`, <0 if older, 0 if equal.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersionTuple(a);
  const pb = parseVersionTuple(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return 0;
}

/**
 * Validates and normalizes a GitHub repository slug ("owner/repo" or full github.com URL).
 */
export function normalizeGitHubRepo(input: string): string | null {
  const trimmed = input.trim().replace(/\.git$/i, "").replace(/\/+$/, "");
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i);
  const candidate = urlMatch ? urlMatch[1] : trimmed;
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(candidate) ? candidate : null;
}

/**
 * Extracts the first `.apk` release asset from a GitHub Release payload.
 */
export function parseGitHubReleaseApk(release: GitHubReleaseLike): ApkReleaseInfo | null {
  if (!release || !release.tag_name) return null;
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const apkAsset =
    assets.find((a) => a.name?.toLowerCase().endsWith(".apk") && a.browser_download_url) ?? null;
  if (!apkAsset || !apkAsset.browser_download_url || !apkAsset.name) return null;

  const tagName = release.tag_name;
  const version = tagName.replace(/^v/i, "");
  return {
    tagName,
    version,
    name: release.name || tagName,
    apkUrl: apkAsset.browser_download_url,
    apkName: apkAsset.name,
    apkSizeBytes: typeof apkAsset.size === "number" ? apkAsset.size : 0,
    publishedAt: release.published_at || "",
    notes: (release.body || "").trim(),
    htmlUrl: release.html_url || apkAsset.browser_download_url,
  };
}

/**
 * Checks GitHub Releases API for a newer APK build of the configured repository.
 */
export async function checkForGitHubApkUpdate(
  repoInput: string,
  currentVersion = APP_VERSION,
  fetchImpl: typeof fetch = fetch
): Promise<ApkUpdateCheckResult> {
  const repo = normalizeGitHubRepo(repoInput);
  if (!repo) {
    return {
      status: "error",
      currentVersion,
      message: "Zadej platný GitHub repozitář ve tvaru vlastnik/repo.",
    };
  }

  try {
    let releasePayload: GitHubReleaseLike | null = null;
    const latestRes = await fetchImpl(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" },
    });

    if (latestRes.ok) {
      releasePayload = (await latestRes.json()) as GitHubReleaseLike;
    } else if (latestRes.status === 404) {
      // Fall back to /releases list (covers prereleases or CI builds)
      const listRes = await fetchImpl(`https://api.github.com/repos/${repo}/releases?per_page=5`, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (listRes.ok) {
        const list = (await listRes.json()) as GitHubReleaseLike[];
        releasePayload = list.find((r) => parseGitHubReleaseApk(r) !== null) ?? list[0] ?? null;
      } else {
        return {
          status: "error",
          currentVersion,
          message: `GitHub API vrátilo stav ${listRes.status} pro ${repo}.`,
        };
      }
    } else {
      return {
        status: "error",
        currentVersion,
        message: `GitHub API vrátilo stav ${latestRes.status} pro ${repo}.`,
      };
    }

    if (!releasePayload) {
      return {
        status: "no-apk-asset",
        currentVersion,
        message: `V repozitáři ${repo} zatím není publikované žádné vydání (Release).`,
      };
    }

    const parsed = parseGitHubReleaseApk(releasePayload);
    if (!parsed) {
      return {
        status: "no-apk-asset",
        currentVersion,
        message: `Vydání ${releasePayload.tag_name ?? "?"} neobsahuje přiložený .apk soubor.`,
      };
    }

    if (compareVersions(parsed.version, currentVersion) > 0) {
      return {
        status: "update-available",
        currentVersion,
        latest: parsed,
        message: `Dostupná nová verze APK ${parsed.tagName} (${parsed.apkName}).`,
      };
    }

    return {
      status: "up-to-date",
      currentVersion,
      latest: parsed,
      message: `Aplikace je aktuální (v${currentVersion}, poslední na GitHubu: ${parsed.tagName}).`,
    };
  } catch (err) {
    return {
      status: "error",
      currentVersion,
      message: `Kontrola aktualizací selhala: ${err instanceof Error ? err.message : "síťová chyba"}`,
    };
  }
}

type CapacitorUpdaterGlobal = typeof globalThis & {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      TermuxBridge?: {
        downloadAndInstallApk?: (opts: {
          url: string;
          fileName: string;
          version: string;
        }) => Promise<{ ok: boolean; message?: string }>;
      };
    };
  };
};

/**
 * Triggers native Android APK download + PackageInstaller via Capacitor TermuxBridge,
 * or falls back to browser download link in web preview.
 */
export async function triggerApkUpdateInstall(
  release: ApkReleaseInfo
): Promise<{ ok: boolean; mode: "native-android" | "web-download"; message: string }> {
  const native = (globalThis as CapacitorUpdaterGlobal).Capacitor;
  const plugin = native?.Plugins?.TermuxBridge;
  if (native?.isNativePlatform?.() && plugin?.downloadAndInstallApk) {
    const res = await plugin.downloadAndInstallApk({
      url: release.apkUrl,
      fileName: release.apkName,
      version: release.version,
    });
    return {
      ok: Boolean(res?.ok),
      mode: "native-android",
      message:
        res?.message ??
        (res?.ok
          ? `Stahuji a spouštím instalátor APK ${release.tagName}…`
          : "Nativní instalace APK se nezdařila."),
    };
  }

  return {
    ok: true,
    mode: "web-download",
    message: `Odkaz na APK ${release.tagName} připraven (${release.apkName}).`,
  };
}
