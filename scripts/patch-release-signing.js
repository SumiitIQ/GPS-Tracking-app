/* Patch the generated android/app/build.gradle to sign `release`
 * with a real release keystore defined in android/keystore.properties.
 * Run after `npx expo prebuild --platform android`.
 * If no keystore.properties exists, leaves the template untouched
 * (release build will fall back to the debug signing config). */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const propsPath = path.join(root, 'android', 'keystore.properties');
const gradlePath = path.join(root, 'android', 'app', 'build.gradle');

if (!fs.existsSync(propsPath) || !fs.existsSync(gradlePath)) {
  console.log('[release-signing] No android/keystore.properties — skipping (template debug signing remains).');
  process.exit(0);
}

const props = {};
for (const line of fs.readFileSync(propsPath, 'utf8').split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const eq = trimmed.indexOf('=');
  if (eq > 0) props[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
}

const required = ['RELEASE_STORE_PASSWORD', 'RELEASE_KEY_ALIAS', 'RELEASE_KEY_PASSWORD'];
const missing = required.filter((k) => !props[k]);
if (missing.length) {
  console.error(`[release-signing] Missing in android/keystore.properties: ${missing.join(', ')}`);
  process.exit(1);
}

let gradle = fs.readFileSync(gradlePath, 'utf8');
if (gradle.includes('releaseSigningProps')) {
  console.log('[release-signing] Already patched.');
  process.exit(0);
}

const loader = `
    def releaseSigningProps = new Properties()
    def releaseSigningPropsFile = rootProject.file('keystore.properties')
    if (releaseSigningPropsFile.exists()) {
        releaseSigningPropsFile.withInputStream { releaseSigningProps.load(it) }
    }
`;

const releaseConfig = `        release {
            storeFile file(releaseSigningProps.getProperty('RELEASE_STORE_FILE', 'release.keystore'))
            storePassword releaseSigningProps.getProperty('RELEASE_STORE_PASSWORD')
            keyAlias releaseSigningProps.getProperty('RELEASE_KEY_ALIAS')
            keyPassword releaseSigningProps.getProperty('RELEASE_KEY_PASSWORD')
        }
`;

if (!gradle.includes('signingConfigs {')) {
  console.error('[release-signing] signingConfigs block not found in build.gradle');
  process.exit(1);
}

gradle = gradle.replace('signingConfigs {', () => `${loader}    signingConfigs {`);
// Insert release config right after the debug config's closing brace.
const debugEnd = gradle.match(/signingConfigs\s*\{[\s\S]*?debug\s*\{[^}]*\}\s*\n/);
if (!debugEnd) {
  console.error('[release-signing] debug signing config not found');
  process.exit(1);
}
const insertAt = debugEnd.index + debugEnd[0].length;
gradle = gradle.slice(0, insertAt) + releaseConfig + gradle.slice(insertAt);

// Point only the release build type at the release signing config.
const releaseBlock = gradle.match(/release\s*\{[\s\S]*?signingConfig signingConfigs\.debug/);
if (!releaseBlock) {
  console.error('[release-signing] release build type signingConfig not found');
  process.exit(1);
}
gradle = gradle.replace(releaseBlock[0], () => releaseBlock[0].replace('signingConfigs.debug', 'signingConfigs.release'));

fs.writeFileSync(gradlePath, gradle);
console.log('[release-signing] Patched android/app/build.gradle for release signing.');
