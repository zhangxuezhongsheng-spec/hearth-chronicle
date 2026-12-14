import fs from 'node:fs'
import path from 'node:path'

const androidDir = process.argv[2]
const versionName = process.argv[3] || '0.5.1'
const versionCode = Number(process.argv[4] || '51') || 51
const keystorePath = process.argv[5]
const storePass = process.argv[6] || 'hearthfire2026'
const keyAlias = process.argv[7] || 'hearthfire'
const keyPass = process.argv[8] || storePass

if (!androidDir) throw new Error('Usage: node patch-android.mjs <androidDir> <versionName> <versionCode> <keystorePath>')

// 1. Patch AndroidManifest.xml: cleartext HTTP (for LAN / custom AI proxies), hardware acceleration, largeHeap
const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml')
let manifest = fs.readFileSync(manifestPath, 'utf8')
if (!manifest.includes('android:usesCleartextTraffic')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:usesCleartextTraffic="true"\n        android:hardwareAccelerated="true"\n        android:largeHeap="true"',
  )
}
if (!manifest.includes('android.permission.INTERNET')) {
  manifest = manifest.replace(
    '</manifest>',
    '    <uses-permission android:name="android.permission.INTERNET" />\n</manifest>',
  )
}
fs.writeFileSync(manifestPath, manifest, 'utf8')
console.log('Patched AndroidManifest.xml')

// 2. Patch app/build.gradle (Groovy DSL): version, noCompress, signingConfigs + buildTypes.release
const gradlePath = path.join(androidDir, 'app/build.gradle')
let gradle = fs.readFileSync(gradlePath, 'utf8')

gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`)

const targetRe = /buildTypes\s*\{\s*release\s*\{/
if (!targetRe.test(gradle)) throw new Error('Could not find buildTypes { release { in app/build.gradle')

const ks = keystorePath.replace(/\\/g, '/')
gradle = gradle.replace(
  targetRe,
  `androidResources {
        noCompress 'webp', 'png', 'woff2', 'ogg', 'mp3'
    }
    signingConfigs {
        release {
            storeFile file("${ks}")
            storePassword "${storePass}"
            keyAlias "${keyAlias}"
            keyPassword "${keyPass}"
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release`,
)

fs.writeFileSync(gradlePath, gradle, 'utf8')
console.log(`Patched app/build.gradle (v${versionName} / code ${versionCode})`)

// 3. Remove adaptive icon XMLs so our high-res custom mipmap launcher PNGs are displayed on all Android versions
const anydpi = path.join(androidDir, 'app/src/main/res/mipmap-anydpi-v26')
if (fs.existsSync(anydpi)) {
  fs.rmSync(anydpi, { recursive: true, force: true })
  console.log('Removed default mipmap-anydpi-v26 adaptive XMLs')
}

// 4. Force UTF-8 encoding for text assets (.js/.mjs/.css/.html/.json/.svg) in Capacitor WebViewLocalServer
// Prevents Android WebView from decoding offline UTF-8 JS modules as ISO-8859-1 / Latin-1 (which triggers SyntaxError: Invalid or unexpected token)
const capServerPath = path.resolve(androidDir, '../node_modules/@capacitor/android/capacitor/src/main/java/com/getcapacitor/WebViewLocalServer.java')
if (fs.existsSync(capServerPath)) {
  let java = fs.readFileSync(capServerPath, 'utf8')
  const oldBlock = `            String mimeType = getMimeType(path, responseStream);
            int statusCode = getStatusCode(responseStream, handler.getStatusCode());
            return new WebResourceResponse(
                mimeType,
                handler.getEncoding(),
                statusCode,
                handler.getReasonPhrase(),
                handler.getResponseHeaders(),
                responseStream
            );`
  const newBlock = `            String mimeType = getMimeType(path, responseStream);
            int statusCode = getStatusCode(responseStream, handler.getStatusCode());
            String enc = handler.getEncoding();
            if (enc == null && (ext.equals(".js") || ext.equals(".mjs") || ext.equals(".css") || ext.equals(".html") || ext.equals(".json") || ext.equals(".svg"))) {
                enc = "utf-8";
            }
            return new WebResourceResponse(
                mimeType,
                enc,
                statusCode,
                handler.getReasonPhrase(),
                handler.getResponseHeaders(),
                responseStream
            );`
  if (java.includes(oldBlock)) {
    java = java.replace(oldBlock, newBlock)
    fs.writeFileSync(capServerPath, java, 'utf8')
    console.log('Patched Capacitor WebViewLocalServer.java to force UTF-8 encoding for JS/CSS/HTML/JSON assets')
  } else {
    console.log('Skipped WebViewLocalServer.java patch (pattern already patched or changed)')
  }
}

// 5. Inject Android native file export & share bridge (window.ElondiaNative) into MainActivity
// Fixes <a download href="blob:..."> being silently ignored in Android WebView on both Offline and Lite APKs.
function findMainActivityJava(dir) {
  if (!fs.existsSync(dir)) return null
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const hit = findMainActivityJava(full)
      if (hit) return hit
    } else if (entry.isFile() && entry.name === 'MainActivity.java') {
      return full
    }
  }
  return null
}

const javaSrcRoot = path.join(androidDir, 'app/src/main/java')
const mainActivityPath = findMainActivityJava(javaSrcRoot)
if (mainActivityPath) {
  const mainSrc = fs.readFileSync(mainActivityPath, 'utf8')
  const pkgMatch = /^\s*package\s+([A-Za-z0-9_.]+)\s*;/m.exec(mainSrc)
  if (!pkgMatch) throw new Error(`Could not determine Java package in ${mainActivityPath}`)
  const pkg = pkgMatch[1]
  const pkgDir = path.dirname(mainActivityPath)

  const bridgeJava = `package ${pkg};

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import org.json.JSONObject;

/**
 * Native file save & system share bridge for Android WebView (Offline & Lite APKs).
 * Exposed as window.ElondiaNative.
 */
public class ElondiaFileBridge {
    private final Activity activity;

    public ElondiaFileBridge(Activity activity) {
        this.activity = activity;
    }

    private static String sanitizeFileName(String raw) {
        if (raw == null || raw.trim().isEmpty()) return "elondia-save.json";
        String cleaned = raw.trim().replaceAll("[\\\\\\\\/:*?\\"<>|\\\\p{Cntrl}]", "_");
        return cleaned.isEmpty() ? "elondia-save.json" : cleaned;
    }

    private static String safeMime(String mime) {
        return (mime == null || mime.trim().isEmpty()) ? "application/json" : mime.trim();
    }

    private static String jsonResult(boolean ok, String pathOrMsg, String error) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            if (pathOrMsg != null) obj.put("path", pathOrMsg);
            if (error != null) obj.put("error", error);
            return obj.toString();
        } catch (Exception e) {
            return ok ? "{\\"ok\\":true}" : "{\\"ok\\":false,\\"error\\":\\"json_error\\"}";
        }
    }

    private void showToast(final String msg) {
        activity.runOnUiThread(() -> Toast.makeText(activity, msg, Toast.LENGTH_LONG).show());
    }

    @JavascriptInterface
    public String saveFile(String fileName, String base64Data, String mimeType) {
        try {
            String safeName = sanitizeFileName(fileName);
            String mime = safeMime(mimeType);
            byte[] bytes = Base64.decode(base64Data != null ? base64Data : "", Base64.DEFAULT);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = activity.getContentResolver();
                ContentValues values = new ContentValues();
                String relDir = Environment.DIRECTORY_DOWNLOADS + "/埃隆迪亚大陆";
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, mime);
                values.put(MediaStore.Downloads.RELATIVE_PATH, relDir);
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    return jsonResult(false, null, "無法在下載目錄建立檔案");
                }
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) return jsonResult(false, null, "無法寫入目標檔案");
                    out.write(bytes);
                    out.flush();
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(uri, values, null, null);

                String displayPath = "Download/埃隆迪亚大陆/" + safeName;
                showToast("已匯出至「下載/埃隆迪亚大陆/" + safeName + "」");
                return jsonResult(true, displayPath, null);
            }

            File baseDir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (baseDir == null) baseDir = activity.getFilesDir();
            File subDir = new File(baseDir, "埃隆迪亚大陆");
            if (!subDir.exists()) subDir.mkdirs();
            File outFile = new File(subDir, safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }
            showToast("已匯出至：" + outFile.getAbsolutePath());
            return jsonResult(true, outFile.getAbsolutePath(), null);
        } catch (Exception e) {
            return jsonResult(false, null, e.getMessage() != null ? e.getMessage() : e.toString());
        }
    }

    @JavascriptInterface
    public String shareFile(String fileName, String base64Data, String mimeType) {
        try {
            String safeName = sanitizeFileName(fileName);
            String mime = safeMime(mimeType);
            byte[] bytes = Base64.decode(base64Data != null ? base64Data : "", Base64.DEFAULT);

            File exportDir = new File(activity.getCacheDir(), "exports");
            if (!exportDir.exists()) exportDir.mkdirs();
            File outFile = new File(exportDir, safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }

            final Uri contentUri = FileProvider.getUriForFile(
                activity,
                activity.getPackageName() + ".fileprovider",
                outFile
            );
            activity.runOnUiThread(() -> {
                Intent shareIntent = new Intent(Intent.ACTION_SEND);
                shareIntent.setType(mime);
                shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                shareIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(shareIntent, "分享檔案：" + safeName);
                activity.startActivity(chooser);
            });
            return jsonResult(true, safeName, null);
        } catch (Exception e) {
            return jsonResult(false, null, e.getMessage() != null ? e.getMessage() : e.toString());
        }
    }
}
`

  const patchedMainJava = `package ${pkg};

import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (this.bridge != null) {
            WebView webView = this.bridge.getWebView();
            if (webView != null) {
                webView.addJavascriptInterface(new ElondiaFileBridge(this), "ElondiaNative");
            }
        }
    }
}
`

  fs.writeFileSync(path.join(pkgDir, 'ElondiaFileBridge.java'), bridgeJava, 'utf8')
  fs.writeFileSync(mainActivityPath, patchedMainJava, 'utf8')
  console.log(`Injected ElondiaFileBridge into ${pkg}.MainActivity`)
} else {
  console.warn('Warning: MainActivity.java not found; skipped ElondiaFileBridge injection')
}

// 6. Ensure FileProvider file_paths.xml allows sharing cache/exports files
const filePathsXml = path.join(androidDir, 'app/src/main/res/xml/file_paths.xml')
if (fs.existsSync(filePathsXml)) {
  let xml = fs.readFileSync(filePathsXml, 'utf8')
  if (!xml.includes('elondia_cache')) {
    xml = xml.replace('</paths>', '    <cache-path name="elondia_cache" path="." />\n</paths>')
    fs.writeFileSync(filePathsXml, xml, 'utf8')
    console.log('Patched file_paths.xml with elondia_cache for native shareFile')
  }
} else {
  fs.mkdirSync(path.dirname(filePathsXml), { recursive: true })
  fs.writeFileSync(
    filePathsXml,
    `<?xml version="1.0" encoding="utf-8"?>\n<paths xmlns:android="http://schemas.android.com/apk/res/android">\n    <external-path name="my_images" path="." />\n    <cache-path name="elondia_cache" path="." />\n</paths>\n`,
    'utf8',
  )
  console.log('Created file_paths.xml with elondia_cache')
}
