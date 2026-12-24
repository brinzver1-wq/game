import type { ExpoConfig } from 'expo/config';

/**
 * Address of the BODY ID web app this phone app shows. A phone cannot reach "localhost": use the address of your
 * computer while testing (http://192.168.…:3000) and your real https address for a release.
 */
const app = new URL(process.env.EXPO_PUBLIC_BODYID_URL ?? 'http://localhost:3000'), secure = app.protocol === 'https:';
const ios = process.env.IOS_BUNDLE_ID ?? 'com.example.bodyid', android = process.env.ANDROID_PACKAGE ?? 'com.example.bodyid';

export default (): ExpoConfig => ({
  name: 'BODY ID', slug: 'body-id', version: '0.1.0', platforms: ['ios', 'android'], orientation: 'default', userInterfaceStyle: 'light',
  icon: './assets/icon.png', backgroundColor: '#efefec', scheme: 'bodyid',
  ios: {
    bundleIdentifier: ios, supportsTablet: true,
    // Universal Links: iOS checks this against /.well-known/apple-app-site-association on the same address.
    associatedDomains: secure ? [`applinks:${app.hostname}`] : [],
    infoPlist: {
      NSCameraUsageDescription: 'BODY ID uses the camera when you take photos of yourself for your body or a try-on picture.',
      NSPhotoLibraryUsageDescription: 'BODY ID opens a photo only when you choose one.',
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: android, permissions: ['android.permission.CAMERA'], blockedPermissions: ['android.permission.RECORD_AUDIO', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE', 'android.permission.SYSTEM_ALERT_WINDOW'],
    // Backups would copy the signed-in session to another device.
    allowBackup: false,
    adaptiveIcon: { foregroundImage: './assets/icon-front.png', monochromeImage: './assets/icon-mono.png', backgroundColor: '#f2c200' },
    // App Links: Android checks this against /.well-known/assetlinks.json on the same address.
    intentFilters: secure ? [{ action: 'VIEW', autoVerify: true, data: [{ scheme: 'https', host: app.hostname, pathPrefix: '/t/' }], category: ['BROWSABLE', 'DEFAULT'] }] : [],
  },
  plugins: [['expo-splash-screen', { backgroundColor: '#e4e4e0', image: './assets/splash.png', imageWidth: 120 }], 'expo-sharing'],
});
