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
