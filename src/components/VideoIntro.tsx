import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

const INTRO_VIDEO = require('../../assets/videos/nirdesh-intro.mp4');

export default function VideoIntro() {
  const [visible, setVisible] = useState(true);

  const player = useVideoPlayer(INTRO_VIDEO, p => {
    p.loop = false;
    p.muted = false;
    p.keepScreenOnWhilePlaying = true;
  });

  const close = useCallback(() => {
    player.pause();
    setVisible(false);
  }, [player]);

  const replay = useCallback(() => {
    setVisible(true);
    try { player.replay(); } catch { /* user can continue */ }
    try { player.play(); } catch { /* user can continue */ }
  }, [player]);

  // Replay whenever the app returns to the foreground.
  const appState = useRef<AppStateStatus>(AppState.currentState);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const previousState = appState.current;
      appState.current = nextState;
      if (
        (previousState === 'inactive' || previousState === 'background') &&
        nextState === 'active'
      ) {
        replay();
      }
    });
    return () => subscription.remove();
  }, [replay]);

  // Play / pause with visibility.
  useEffect(() => {
    if (!visible) {
      player.pause();
      return;
    }
    try { player.replay(); } catch { /* user can continue */ }
    try { player.play(); } catch { /* user can continue */ }
  }, [visible, player]);

  // Dismiss automatically when the 4.9s intro finishes.
  useEventListener(player, 'playToEnd', () => { close(); });

  return (
    <Modal
      transparent={false}
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => { close(); }}
    >
      <View style={styles.container}>
        <VideoView
          style={styles.video}
          player={player}
          contentFit="contain"
          nativeControls={false}
          playsInline
          fullscreenOptions={{ enable: false }}
        />

        <SafeAreaView style={styles.overlay} pointerEvents="box-none">
          <TouchableOpacity
            style={styles.skipBtn}
            onPress={() => { close(); }}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Skip intro"
          >
            <Text style={styles.skipText}>Skip</Text>
            <Ionicons name="chevron-forward" size={16} color="#fff" />
          </TouchableOpacity>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  video: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  overlay: { ...StyleSheet.absoluteFill, justifyContent: 'flex-start', alignItems: 'flex-end' },
  skipBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    margin: 14, paddingHorizontal: 14, paddingVertical: 9,
    borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)',
  },
  skipText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
