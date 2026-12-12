const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Keep Metro's scan/watch surface focused on source + assets.
// Excludes generated native build outputs, caches, vendor docs/tests,
// and root screenshots. Nothing is deleted; resolution is unaffected.
const extraBlockList = [
  /[/\\]\.git[/\\]/,
  /[/\\]\.gradle[/\\]/,
  /[/\\]\.gradle_fresh[/\\]/,
  /[/\\]android[/\\]app[/\\]build[/\\]/,
  /[/\\]android[/\\]build[/\\]/,
  /[/\\]android[/\\]\.gradle[/\\]/,
  /[/\\]\.expo[/\\]/,
  /[/\\]summitiq_alpine_ui[/\\]/,
  /[/\\]node_modules[/\\].*[/\\](?:test|tests|__tests__|docs|examples)[/\\]/,
  /[/\\]screenshot[_-][^/\\]*\.(?:png|jpe?g|webp)$/,
  /[/\\]logcat[^/\\]*\.txt$/,
];
const existingBlockList = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(existingBlockList)
    ? existingBlockList
    : existingBlockList
      ? [existingBlockList]
      : []),
  ...extraBlockList,
];

// Shim react-native-maps on web/SSR to prevent "codegenNativeComponent is not a function" crash.
// The map only runs natively on Android — the web platform is not supported.
const originalResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && moduleName === 'react-native-maps') {
    return { type: 'empty' };
  }
  if (originalResolveRequest) {
    return originalResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
