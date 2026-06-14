import { useEffect, useCallback } from 'react';
import { Slot, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '../lib/auth-context';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Colors } from '../constants/Colors';
import MedicationAlarmAlerter from '../components/MedicationAlarmAlerter';
import NotificationBanner from '../components/NotificationBanner';
import { initNotifications } from '../lib/notifications';
import { useRealtimeNotifications } from '../lib/realtime-notifications';
import { registerBackgroundSync, unregisterBackgroundSync } from '../lib/background-sync';

function AuthGate() {
  const { session, loading, user } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const { latest, dismiss } = useRealtimeNotifications(user?.id);

  useEffect(() => {
    console.log(`[AuthGate] user=${user?.id}, session=${!!session}`);
  }, [user, session]);

  useEffect(() => {
    if (session) {
      initNotifications();
      registerBackgroundSync(30);
    } else {
      unregisterBackgroundSync();
    }
  }, [session]);

  useEffect(() => {
    if (loading) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!session && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (session && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [session, loading, segments]);

  const handleNotifPress = useCallback(
    (notif: { category: string }) => {
      if (notif.category === 'medication') router.push('/(tabs)/medications');
      else if (notif.category === 'vital') router.push('/(tabs)/vitals');
    },
    [router]
  );

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={Colors.brand[500]} />
      </View>
    );
  }

  return (
    <>
      <Slot />
      {session && <MedicationAlarmAlerter />}
      <NotificationBanner notification={latest} onPress={handleNotifPress} onDismiss={dismiss} />
    </>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <AuthGate />
    </AuthProvider>
  );
}

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
});
