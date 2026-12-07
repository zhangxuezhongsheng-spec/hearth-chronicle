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

// 2. Patch app/build.gradle: versionName, versionCode, noCompress for webp/png/woff2, and release signingConfig
const gradlePath = path.join(androidDir, 'app/build.gradle')
let gradle = fs.readFileSync(gradlePath, 'utf8')

gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`)

// Avoid re-compressing already-compressed WebP/PNG/WOFF2 assets for faster loading & smaller overhead
if (!gradle.includes('noCompress')) {
  gradle = gradle.replace(
    'buildTypes {',
    `androidResources {\n        noCompress += ["webp", "png", "woff2", "ogg", "mp3"]\n    }\n    signingConfigs {\n        release {\n            storeFile file("${keystorePath.replace(/\\/g, '/')}")\n            storePassword "${storePass}"\n            keyAlias "${keyAlias}"\n            keyPassword "${keyPass}"\n        }\n    }\n    buildTypes {`,
  )
}

gradle = gradle.replace(
  /release\s*\{/,
  'release {\n            signingConfig signingConfigs.release',
)

fs.writeFileSync(gradlePath, gradle, 'utf8')
console.log(`Patched app/build.gradle (v${versionName} / code ${versionCode})`)

// 3. Remove adaptive icon XMLs so our high-res custom mipmap launcher PNGs are displayed on all Android versions
const anydpi = path.join(androidDir, 'app/src/main/res/mipmap-anydpi-v26')
if (fs.existsSync(anydpi)) {
  fs.rmSync(anydpi, { recursive: true, force: true })
  console.log('Removed default mipmap-anydpi-v26 adaptive XMLs')
}
