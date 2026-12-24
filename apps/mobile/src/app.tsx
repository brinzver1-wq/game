/**
 * The phone app. The product itself is the web app, shown full screen; this shell adds what a browser cannot do:
 * links from shops open here directly, the camera asks once, downloads go to the share sheet, and shops open outside.
 */
import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import * as Splash from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, KeyboardAvoidingView, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewProps } from 'react-native-webview';
import { fileFrom, pageFor, whereTo, type PageFile } from './links.ts';

const APP = (process.env.EXPO_PUBLIC_BODYID_URL ?? 'http://localhost:3000').replace(/\/$/, ''), START = `${APP}/start`, ANDROID = Platform.OS === 'android';
void Splash.preventAutoHideAsync();

const outside = (url: string) => { Linking.openURL(url).catch(() => Alert.alert('This link could not be opened.')); };
/** Personal data must not stay behind in the app's cache once it was shared. */
async function share({ name, mime, base64 }: PageFile) {
  const file = new File(Paths.cache, name);
  try { await file.write(base64, { encoding: 'base64' }); await shareAsync(file.uri, { mimeType: mime }); } catch { Alert.alert('The file could not be saved.', 'Please try again.'); } finally { if (file.exists) await file.delete(); }
}

function Shell() {
  const web = useRef<WebView<WebViewProps>>(null), back = useRef(false), insets = useSafeAreaInsets();
  const [page, setPage] = useState<string | null>(null), [failed, setFailed] = useState(false), [run, setRun] = useState(0);
  const again = () => { setFailed(false); setRun((n) => n + 1); };

  useEffect(() => {
    // Both a cold start and a link that arrives while the app is open end up on the page of that link.
    const open = (url: string | null | undefined, start?: string) => { const p = pageFor(url, APP, __DEV__) ?? start; if (p) { setPage(p); setFailed(false); } };
    Linking.getInitialURL().then((u) => open(u, START), () => open(null, START));
    const links = Linking.addEventListener('url', (e) => open(e.url)), key = BackHandler.addEventListener('hardwareBackPress', () => { if (!back.current) return false; web.current?.goBack(); return true; });
    return () => { links.remove(); key.remove(); };
  }, []);

  return <KeyboardAvoidingView enabled={ANDROID} behavior="padding" style={[s.fill, ANDROID && { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
    <StatusBar style="dark" />
    {page && !failed && <WebView<WebViewProps> key={run} ref={web} style={s.fill} source={{ uri: page }} originWhitelist={['*']}
      onShouldStartLoadWithRequest={({ url, isTopFrame }) => { const to = whereTo(url, APP); if (to === 'browser' && isTopFrame !== false) outside(url); return to === 'here'; }}
      onNavigationStateChange={(n) => { back.current = n.canGoBack; }} onLoadEnd={() => void Splash.hideAsync()} onError={() => { setFailed(true); void Splash.hideAsync(); }}
      onMessage={({ nativeEvent: m }) => { const file = whereTo(m.url, APP) === 'here' ? fileFrom(m.data) : null; if (file) void share(file); }}
      onContentProcessDidTerminate={() => web.current?.reload()} onRenderProcessGone={again}
      applicationNameForUserAgent="BodyIDApp/0.1" mediaCapturePermissionGrantType="grantIfSameHostElsePrompt" mediaPlaybackRequiresUserAction={false} allowsInlineMediaPlayback
      contentInsetAdjustmentBehavior="never" bounces={false} overScrollMode="never" allowsBackForwardNavigationGestures setSupportMultipleWindows={false} thirdPartyCookiesEnabled={false} allowFileAccess={false} webviewDebuggingEnabled={__DEV__} />}
    {failed && <View style={s.failed} accessibilityRole="alert"><Text style={s.title}>BODY ID cannot be reached</Text><Text style={s.text}>Check your internet connection, then try again.</Text>
      {__DEV__ && <Text style={s.text}>Testing: this app looks for {APP}. Set EXPO_PUBLIC_BODYID_URL to an address your phone can open.</Text>}
      <Pressable accessibilityRole="button" onPress={again} style={({ pressed }) => [s.button, pressed && { opacity: 0.8 }]}><Text style={s.buttonText}>Try again</Text></Pressable></View>}
  </KeyboardAvoidingView>;
}
export default function App() { return <SafeAreaProvider><Shell /></SafeAreaProvider>; }

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#efefec' }, failed: { flex: 1, justifyContent: 'center', gap: 12, padding: 28 },
  title: { fontSize: 26, fontWeight: '700', color: '#16181a' }, text: { fontSize: 16, lineHeight: 24, color: '#55595c' },
  button: { minHeight: 48, marginTop: 8, borderRadius: 10, backgroundColor: '#16181a', alignItems: 'center', justifyContent: 'center' }, buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
});
