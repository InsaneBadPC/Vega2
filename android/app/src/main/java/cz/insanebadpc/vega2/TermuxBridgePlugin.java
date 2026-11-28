package cz.insanebadpc.vega2;

import android.app.ActivityManager;
import android.app.DownloadManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.util.DisplayMetrics;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Native Android Capacitor bridge for:
 *  - Termux CLI execution (RUN_COMMAND, Android 8+ startForegroundService)
 *  - Live Android telemetry (CPU, RAM, Battery, Network speed Mbps, Signal bars, Display)
 *  - Native GitHub Release OTA APK download & PackageInstaller launch
 */
@CapacitorPlugin(name = "TermuxBridge")
public class TermuxBridgePlugin extends Plugin {
    private static final AtomicInteger NEXT_ID = new AtomicInteger(1000);
    private static final Map<Integer, PluginCall> CALLS = new ConcurrentHashMap<>();
    private static final int MAX_OUTPUT_CHARS = 262144;
    private static final String TERMUX_HOME = "/data/data/com.termux/files/home";
    private static long lastCpuTotal = 0L;
    private static long lastCpuIdle = 0L;

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        CALLS.clear();
    }

    @PluginMethod
    public void runCommand(PluginCall call) {
        String command = call.getString("command", "").trim();
        String cwd = call.getString("cwd", "~").trim();
        String shell = normalizeShell(call.getString("shell", "bash"));
        Long requestedTimeout = call.getLong("timeoutMs");
        long timeoutMs = requestedTimeout == null ? 120000L : requestedTimeout;
        timeoutMs = Math.max(5000L, Math.min(1800000L, timeoutMs));
        if (command.isEmpty()) {
            JSObject result = new JSObject();
            result.put("ok", false);
            result.put("stdout", "");
            result.put("stderr", "Příkaz je prázdný.");
            result.put("code", 1);
            result.put("reason", "empty_command");
            call.resolve(result);
            return;
        }
        if (!isTermuxInstalled()) {
            JSObject result = new JSObject();
            result.put("ok", false);
            result.put("stdout", "");
            result.put("stderr", "Aplikace Termux (com.termux) není v telefonu nainstalována.");
            result.put("code", 127);
            result.put("reason", "termux_not_installed");
            call.resolve(result);
            return;
        }

        final int executionId = NEXT_ID.incrementAndGet();
        CALLS.put(executionId, call);
        call.setKeepAlive(true);

        String bootstrappedCommand = buildBootstrappedCommand(command);

        Intent intent = new Intent("com.termux.RUN_COMMAND");
        intent.setClassName("com.termux", "com.termux.app.RunCommandService");
        intent.putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/" + shell);
        intent.putExtra("com.termux.RUN_COMMAND_ARGUMENTS", new String[]{"-lc", bootstrappedCommand});
        intent.putExtra("com.termux.RUN_COMMAND_WORKDIR", normalizeWorkdir(cwd));
        intent.putExtra("com.termux.RUN_COMMAND_BACKGROUND", true);
        intent.putExtra("com.termux.RUN_COMMAND_SESSION_ACTION", "0");
        intent.putExtra("com.termux.RUN_COMMAND_COMMAND_LABEL", "Vega2");
        intent.putExtra("com.termux.RUN_COMMAND_COMMAND_DESCRIPTION", "Command requested by Vega2.");

        Intent resultIntent = new Intent(getContext(), TermuxResultReceiver.class);
        resultIntent.putExtra(TermuxResultReceiver.EXTRA_EXECUTION_ID, executionId);
        int flags = PendingIntent.FLAG_ONE_SHOT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
        PendingIntent pendingIntent = PendingIntent.getBroadcast(getContext(), executionId, resultIntent, flags);
        intent.putExtra("com.termux.RUN_COMMAND_PENDING_INTENT", pendingIntent);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
                if (CALLS.containsKey(executionId)) {
                    resolveCommand(
                            executionId,
                            "",
                            "Termux RunCommandService neodpověděl (povol v Termuxu allow-external-apps=true a v nastavení Androidu oprávnění RUN_COMMAND pro Vega2, nebo zapni Local HTTP Bridge 127.0.0.1:8765).",
                            124,
                            "termux_intent_timeout"
                    );
                }
            }, timeoutMs);
        } catch (Exception error) {
            resolveCommand(
                    executionId,
                    "",
                    "Nelze spustit Termux RunCommandService: " + error.getMessage() + " (povol v nastavení Androidu oprávnění 'Spouštět příkazy v prostředí Termux' / RUN_COMMAND nebo použij Local HTTP Bridge 127.0.0.1:8765).",
                    126,
                    "termux_permission_denied"
            );
        }
    }

    @PluginMethod
    public void cancelCommand(PluginCall call) {
        Integer executionId = call.getInt("executionId");
        if (executionId != null && CALLS.containsKey(executionId)) {
            resolveCommand(
                    executionId,
                    "",
                    "Příkaz byl zrušen uživatelem. Proces v Termuxu může dobíhat.",
                    130,
                    "cancelled"
            );
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        call.resolve(out);
    }

    @PluginMethod
    public void getSystemInfo(PluginCall call) {
        Context ctx = getContext();
        JSObject out = new JSObject();
        out.put("platform", "android");
        out.put("termuxInstalled", isTermuxInstalled());
        out.put("cores", Runtime.getRuntime().availableProcessors());

        Integer cpuPct = readCpuPercent();
        if (cpuPct != null) {
            out.put("cpuPercent", cpuPct);
        }

        // Real Android RAM usage via ActivityManager
        ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
        if (am != null) {
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            if (mi.totalMem > 0) {
                long used = mi.totalMem - mi.availMem;
                int ramPercent = (int) Math.round((used * 100.0) / mi.totalMem);
                out.put("ramPercent", Math.max(1, Math.min(100, ramPercent)));
                out.put("totalRamMb", Math.round(mi.totalMem / (1024.0 * 1024.0)));
                out.put("availRamMb", Math.round(mi.availMem / (1024.0 * 1024.0)));
            }
        }

        // Real battery level & charging state
        BatteryManager bm = (BatteryManager) ctx.getSystemService(Context.BATTERY_SERVICE);
        if (bm != null) {
            int battery = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
            if (battery >= 0) out.put("batteryPercent", battery);
            int status = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_STATUS);
            boolean charging =
                    status == BatteryManager.BATTERY_STATUS_CHARGING
                            || status == BatteryManager.BATTERY_STATUS_FULL;
            out.put("batteryCharging", charging);
        }

        // Real network transport, link speed (Mbps), and signal bars
        ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        String transport = "offline";
        double downlinkMbps = 0.0;
        double uplinkMbps = 0.0;
        int signalLevel = 0;
        if (cm != null) {
            NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
            if (caps != null) {
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) transport = "wifi";
                else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) transport = "cellular";
                else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) transport = "ethernet";
                else transport = "online";

                int downKbps = caps.getLinkDownstreamBandwidthKbps();
                int upKbps = caps.getLinkUpstreamBandwidthKbps();
                if (downKbps > 0) downlinkMbps = Math.round((downKbps / 1000.0) * 10.0) / 10.0;
                if (upKbps > 0) uplinkMbps = Math.round((upKbps / 1000.0) * 10.0) / 10.0;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    int dbm = caps.getSignalStrength();
                    if (dbm != Integer.MIN_VALUE) {
                        if (dbm >= -55) signalLevel = 4;
                        else if (dbm >= -67) signalLevel = 3;
                        else if (dbm >= -78) signalLevel = 2;
                        else signalLevel = 1;
                    } else {
                        signalLevel = 4;
                    }
                } else {
                    signalLevel = 4;
                }
            }
        }
        out.put("networkTransport", transport);
        out.put("downlinkMbps", downlinkMbps);
        out.put("uplinkMbps", uplinkMbps);
        out.put("signalLevel", signalLevel);

        // Real display metrics
        DisplayMetrics dm = ctx.getResources().getDisplayMetrics();
        out.put("displayWidth", dm.widthPixels);
        out.put("displayHeight", dm.heightPixels);
        out.put("density", dm.density);

        call.resolve(out);
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String url = call.getString("url", "").trim();
        String rawFileName = call.getString("fileName", "vega2-update.apk").trim();
        String version = call.getString("version", "latest").trim();

        if (!url.startsWith("https://")) {
            call.reject("APK update URL must use HTTPS");
            return;
        }

        String baseName = new File(rawFileName).getName().replaceAll("[^a-zA-Z0-9._-]", "_");
        if (baseName.isEmpty() || baseName.equals(".") || baseName.equals("..")) {
            baseName = "vega2-update.apk";
        }
        if (!baseName.toLowerCase().endsWith(".apk")) {
            baseName = baseName + ".apk";
        }

        Context ctx = getContext();
        DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
        if (dm == null) {
            call.reject("DownloadManager unavailable");
            return;
        }

        File outDir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (outDir == null) {
            call.reject("Storage directory unavailable");
            return;
        }
        File targetFile = new File(outDir, baseName);
        try {
            String canonicalDir = outDir.getCanonicalPath() + File.separator;
            String canonicalTarget = targetFile.getCanonicalPath();
            if (!canonicalTarget.startsWith(canonicalDir)) {
                call.reject("Invalid APK destination file name");
                return;
            }
        } catch (Exception e) {
            call.reject("Invalid APK destination path", e);
            return;
        }
        if (targetFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            targetFile.delete();
        }

        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
        req.setTitle("Vega2 " + version);
        req.setDescription("Stahování aktualizace APK z GitHub Releases");
        req.addRequestHeader("Accept", "application/octet-stream");
        req.addRequestHeader("User-Agent", "InsaneAIAgentVR-OTA/1.0");
        req.setMimeType("application/vnd.android.package-archive");
        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        req.setDestinationUri(Uri.fromFile(targetFile));
        long downloadId = dm.enqueue(req);

        BroadcastReceiver onComplete = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) {
                long finishedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                if (finishedId != downloadId) return;
                try {
                    c.unregisterReceiver(this);
                } catch (Exception ignored) {
                }

                DownloadManager.Query query = new DownloadManager.Query().setFilterById(downloadId);
                try (android.database.Cursor cursor = dm.query(query)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int statusIdx = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                        if (statusIdx >= 0 && cursor.getInt(statusIdx) != DownloadManager.STATUS_SUCCESSFUL) {
                            return;
                        }
                    }
                } catch (Exception ignored) {
                }

                if (!isValidApkFile(targetFile)) {
                    return;
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && !c.getPackageManager().canRequestPackageInstalls()) {
                    Intent permIntent = new Intent(
                            android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + c.getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    c.startActivity(permIntent);
                    return;
                }

                Uri apkUri = FileProvider.getUriForFile(
                        c,
                        c.getPackageName() + ".fileprovider",
                        targetFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK
                                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                                | Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
                c.startActivity(installIntent);
            }
        };

        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ctx.registerReceiver(onComplete, filter, Context.RECEIVER_EXPORTED);
        } else {
            ctx.registerReceiver(onComplete, filter);
        }

        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("downloadId", downloadId);
        res.put("message", "Stahuji APK " + version + " přes Android DownloadManager…");
        call.resolve(res);
    }

    /**
     * Verifies that the downloaded file exists, is at least 512 KB, and begins with standard
     * ZIP/APK magic bytes (PK\x03\x04) so an HTML redirect or corrupted response is never
     * passed to Android PackageInstaller.
     */
    private boolean isValidApkFile(File file) {
        if (file == null || !file.exists() || file.length() < 512 * 1024L) {
            return false;
        }
        try (java.io.FileInputStream fis = new java.io.FileInputStream(file)) {
            byte[] header = new byte[4];
            if (fis.read(header) != 4) return false;
            return header[0] == 0x50
                    && header[1] == 0x4B
                    && header[2] == 0x03
                    && header[3] == 0x04;
        } catch (Exception e) {
            return false;
        }
    }

    private Integer readCpuPercent() {
        try (BufferedReader reader = new BufferedReader(new FileReader("/proc/stat"))) {
            String line = reader.readLine();
            if (line == null || !line.startsWith("cpu ")) return null;
            String[] parts = line.trim().split("\\s+");
            if (parts.length < 5) return null;
            long user = Long.parseLong(parts[1]);
            long nice = Long.parseLong(parts[2]);
            long sys = Long.parseLong(parts[3]);
            long idle = Long.parseLong(parts[4]);
            long iowait = parts.length > 5 ? Long.parseLong(parts[5]) : 0L;
            long total = user + nice + sys + idle + iowait;
            long idleAll = idle + iowait;
            if (lastCpuTotal == 0L) {
                lastCpuTotal = total;
                lastCpuIdle = idleAll;
                return null;
            }
            long deltaTotal = total - lastCpuTotal;
            long deltaIdle = idleAll - lastCpuIdle;
            lastCpuTotal = total;
            lastCpuIdle = idleAll;
            if (deltaTotal <= 0L) return null;
            int pct = (int) Math.round(((deltaTotal - deltaIdle) * 100.0) / deltaTotal);
            return Math.max(1, Math.min(100, pct));
        } catch (Exception ignored) {
            return null;
        }
    }

    private String normalizeShell(String shell) {
        if (shell == null) return "bash";
        String lower = shell.trim().toLowerCase();
        if (lower.equals("zsh") || lower.equals("sh") || lower.equals("bash")) {
            return lower;
        }
        return "bash";
    }

    private boolean isTermuxInstalled() {
        try {
            getContext().getPackageManager().getPackageInfo("com.termux", 0);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private String normalizeWorkdir(String cwd) {
        if (cwd == null || cwd.isEmpty() || cwd.equals("~")) return TERMUX_HOME;
        String candidate = cwd.startsWith("~/")
                ? TERMUX_HOME + "/" + cwd.substring(2)
                : cwd.startsWith("/")
                        ? cwd
                        : TERMUX_HOME + "/" + cwd;
        try {
            String normalized = new File(candidate).toURI().normalize().getPath();
            if (normalized != null && normalized.length() > 1 && normalized.endsWith("/")) {
                normalized = normalized.substring(0, normalized.length() - 1);
            }
            if (normalized != null && (normalized.equals(TERMUX_HOME)
                    || normalized.startsWith(TERMUX_HOME + "/")
                    || normalized.startsWith("/storage/emulated/0"))) {
                return normalized;
            }
        } catch (Exception ignored) {
        }
        return TERMUX_HOME;
    }

    /**
     * Ensures CLI agents (kilocode, antigravity, freebuff) and Vega scripts running via
     * RUN_COMMAND always inherit full Termux PATH (pkg, npm, pip, cargo), non-interactive
     * package installation flags, and shared ~/.agent memory/skills home.
     */
    private String buildBootstrappedCommand(String command) {
        return "export PREFIX=/data/data/com.termux/files/usr; "
                + "export HOME=/data/data/com.termux/files/home; "
                + "export PATH=\"$PREFIX/bin:$HOME/.opencode/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/bin:$HOME/go/bin:$HOME/.cargo/bin:$PATH\"; "
                + "export DEBIAN_FRONTEND=noninteractive; "
                + "export AGENT_HOME=\"$HOME/.agent\"; "
                + "export TERMUX_ALLOW_TOOL_INSTALL=1; "
                + "mkdir -p \"$AGENT_HOME/memory/global\" \"$AGENT_HOME/skills\" 2>/dev/null || true; "
                + command;
    }

    private static String truncateOutput(String text) {
        if (text == null) return "";
        if (text.length() <= MAX_OUTPUT_CHARS) return text;
        return text.substring(0, MAX_OUTPUT_CHARS) + "\n… [výstup zkrácen na 256 KB]";
    }

    static void resolveCommand(int executionId, String stdout, String stderr, int exitCode, String error) {
        PluginCall call = CALLS.remove(executionId);
        if (call == null) return;
        JSObject result = new JSObject();
        result.put("ok", error == null && exitCode == 0);
        result.put("stdout", truncateOutput(stdout));
        result.put("stderr", truncateOutput(stderr));
        result.put("code", exitCode);
        if (error != null) result.put("reason", error);
        call.resolve(result);
    }
}
