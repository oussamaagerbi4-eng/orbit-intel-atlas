package com.tiu.intel;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.util.List;
import java.util.UUID;

@CapacitorPlugin(name = "ExternalOpen")
public class ExternalOpenPlugin extends Plugin {

    private static final long STALE_EXPORT_MS = 24L * 60L * 60L * 1000L;
    private static final java.util.Set<String> BLOCKED_EXTENSIONS = new java.util.HashSet<>(
        java.util.Arrays.asList(
            "apk", "app", "bat", "cmd", "com", "cpl", "deb", "dmg", "exe", "hta", "jar",
            "js", "jse", "lnk", "msi", "pkg", "ps1", "reg", "rpm", "scr", "sh", "vbe",
            "vbs", "wsf", "wsh"
        )
    );
    private static final java.util.Set<String> PREFERRED_PACKAGES = new java.util.HashSet<>(
        java.util.Arrays.asList(
            "com.microsoft.office.word",
            "com.microsoft.office.excel",
            "com.microsoft.office.powerpoint"
        )
    );

    @PluginMethod
    public void openFile(PluginCall call) {
        String filename = call.getString("filename", "file");
        String data = call.getString("data");
        String mimeType = normalizeMimeType(call.getString("mimeType"));
        String preferredPackage = normalizePreferredPackage(call.getString("preferredPackage"));
        if (data == null || data.isEmpty()) {
            call.resolve(status("failed"));
            return;
        }
        if (isBlockedFilename(filename)) {
            call.resolve(status("unsupported"));
            return;
        }

        Activity activity = getActivity();
        Context context = getContext();
        if (activity == null || context == null) {
            call.resolve(status("failed"));
            return;
        }

        byte[] bytes;
        try {
            bytes = Base64.decode(data, Base64.DEFAULT);
        } catch (IllegalArgumentException ex) {
            call.resolve(status("failed"));
            return;
        }
        if (bytes.length == 0) {
            call.resolve(status("failed"));
            return;
        }

        File baseRoot = new File(context.getCacheDir(), "external-open");
        File exportDir = null;
        try {
            if (!baseRoot.exists() && !baseRoot.mkdirs()) {
                call.resolve(status("failed"));
                return;
            }
            cleanupStaleExports(baseRoot);
            exportDir = new File(baseRoot, "open-" + UUID.randomUUID().toString());
            if (!exportDir.mkdirs()) {
                call.resolve(status("failed"));
                return;
            }
            File outFile = new File(exportDir, safeFilename(filename));
            String basePath = baseRoot.getCanonicalPath() + File.separator;
            if (!outFile.getCanonicalPath().startsWith(basePath)) {
                deleteRecursively(exportDir);
                call.resolve(status("failed"));
                return;
            }
            try (FileOutputStream out = new FileOutputStream(outFile)) {
                out.write(bytes);
            }

            Uri uri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                outFile
            );
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, mimeType);
            intent.setClipData(ClipData.newRawUri("", uri));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            // A chooser intent itself always resolves to the system chooser, so
            // ActivityNotFoundException is not enough to detect a missing app.
            // Check for a matching VIEW handler first.
            List<ResolveInfo> handlers = context.getPackageManager()
                .queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY);
            if (handlers == null || handlers.isEmpty()) {
                deleteRecursively(exportDir);
                call.resolve(status("no-app"));
                return;
            }

            // Office files target the matching Microsoft app when installed.
            // If it is absent we report no-app (the UI then offers download)
            // instead of silently opening a different app under a Word/Excel/
            // PowerPoint label.
            if (preferredPackage != null) {
                boolean installed = false;
                for (ResolveInfo info : handlers) {
                    if (info.activityInfo != null
                        && preferredPackage.equals(info.activityInfo.packageName)) {
                        installed = true;
                        break;
                    }
                }
                if (!installed) {
                    deleteRecursively(exportDir);
                    call.resolve(status("no-app"));
                    return;
                }
                Intent targeted = new Intent(intent);
                targeted.setPackage(preferredPackage);
                targeted.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                final File cleanupOnFailure = exportDir;
                getBridge().executeOnMainThread(() -> {
                    try {
                        activity.startActivity(targeted);
                        call.resolve(status("opened"));
                    } catch (ActivityNotFoundException ex) {
                        deleteRecursively(cleanupOnFailure);
                        call.resolve(status("no-app"));
                    } catch (Exception ex) {
                        deleteRecursively(cleanupOnFailure);
                        call.resolve(status("failed"));
                    }
                });
                return;
            }

            Intent chooser = Intent.createChooser(intent, null);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            final File cleanupOnFailure = exportDir;
            getBridge().executeOnMainThread(() -> {
                try {
                    activity.startActivity(chooser);
                    call.resolve(status("opened"));
                } catch (ActivityNotFoundException ex) {
                    deleteRecursively(cleanupOnFailure);
                    call.resolve(status("no-app"));
                } catch (Exception ex) {
                    deleteRecursively(cleanupOnFailure);
                    call.resolve(status("failed"));
                }
            });
        } catch (Exception ex) {
            if (exportDir != null) {
                deleteRecursively(exportDir);
            }
            call.resolve(status("failed"));
        }
    }

    private JSObject status(String value) {
        JSObject result = new JSObject();
        result.put("status", value);
        return result;
    }

    private String normalizeMimeType(String mimeType) {
        if (mimeType != null && mimeType.matches("^[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+$")) {
            return mimeType;
        }
        return "*/*";
    }

    private String normalizePreferredPackage(String preferredPackage) {
        if (preferredPackage != null && PREFERRED_PACKAGES.contains(preferredPackage)) {
            return preferredPackage;
        }
        return null;
    }

    private boolean isBlockedFilename(String raw) {
        String base = safeFilename(raw);
        int dot = base.lastIndexOf('.');
        if (dot < 0 || dot == base.length() - 1) {
            return false;
        }
        return BLOCKED_EXTENSIONS.contains(base.substring(dot + 1).toLowerCase(java.util.Locale.ROOT));
    }

    private String safeFilename(String raw) {
        String name = raw == null ? "" : raw.trim();
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (slash >= 0) {
            name = name.substring(slash + 1);
        }
        name = name.replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]", "_").trim();
        while (name.endsWith(".") || name.endsWith(" ")) {
            name = name.substring(0, name.length() - 1);
        }
        if (name.isEmpty() || name.equals(".") || name.equals("..")) {
            return "file";
        }
        String base = name.contains(".") ? name.substring(0, name.indexOf('.')) : name;
        if (base.matches("(?i)^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$")) {
            name = "_" + name;
        }
        if (name.length() > 180) {
            int dot = name.lastIndexOf('.');
            if (dot > 0 && name.length() - dot <= 20) {
                String ext = name.substring(dot);
                name = name.substring(0, Math.min(dot, 180 - ext.length())) + ext;
            } else {
                name = name.substring(0, 180);
            }
        }
        return name;
    }

    private void cleanupStaleExports(File root) {
        File[] children = root.listFiles();
        if (children == null) {
            return;
        }
        long cutoff = System.currentTimeMillis() - STALE_EXPORT_MS;
        for (File child : children) {
            if (child.lastModified() < cutoff) {
                deleteRecursively(child);
            }
        }
    }

    private void deleteRecursively(File file) {
        if (file == null || !file.exists()) {
            return;
        }
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        file.delete();
    }
}
