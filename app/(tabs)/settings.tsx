import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Switch,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '../../lib/auth-context';
import {
  fetchPreferences,
  updatePreference,
  clearPreferencesCache,
} from '../../lib/notification-preferences';
import { Colors } from '../../constants/Colors';
import * as SecureStore from 'expo-secure-store';
import { supabase } from '../../lib/supabase';

export default function SettingsScreen() {
  const { user, signOut } = useAuth();
  const [hrAlerts, setHrAlerts] = useState(true);
  const [spo2Alerts, setSpo2Alerts] = useState(true);
  const [dailyReports, setDailyReports] = useState(false);
  const [loadingPrefs, setLoadingPrefs] = useState(true);
  const [isPaired, setIsPaired] = useState(false);
  const [quickPairing, setQuickPairing] = useState(false);
  const [pairCode, setPairCode] = useState('');
  const [claimingCode, setClaimingCode] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const codeInputRef = useRef<string>('');

  const email = user?.email ?? 'Unknown';
  const initial = email.charAt(0).toUpperCase();
  const apiUrl = process.env.EXPO_PUBLIC_API_URL || 'https://zorabihealth.vercel.app';

  useEffect(() => {
    checkPairingStatus();
  }, []);

  const checkPairingStatus = async () => {
    try {
      const session = (await supabase.auth.getSession()).data.session;
      if (!session) return;
      const res = await fetch(`${apiUrl}/api/notifications/devices`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json();
      const hasActivePairing = json.devices?.some((d: any) => d.is_active) ?? false;
      setIsPaired(hasActivePairing);
      if (hasActivePairing) {
        await SecureStore.setItemAsync('zorabi_paired', 'true');
      } else {
        await SecureStore.deleteItemAsync('zorabi_paired').catch(() => {});
      }
    } catch {
      SecureStore.getItemAsync('zorabi_paired').then((val) => {
        setIsPaired(val === 'true');
      });
    }
  };

  useEffect(() => {
    if (!user) return;
    clearPreferencesCache();
    fetchPreferences(user).then((prefs) => {
      setHrAlerts(prefs.vital_alerts);
      setSpo2Alerts(prefs.medication_reminders);
      setDailyReports(prefs.app_notifications);
      setLoadingPrefs(false);
    });
  }, [user]);

  const handleToggle = useCallback(
    (key: 'vital_alerts' | 'medication_reminders' | 'app_notifications', value: boolean) => {
      if (!user) return;
      updatePreference(user, key, value);
    },
    [user]
  );

  const router = useRouter();

  const handleQuickPair = async () => {
    setQuickPairing(true);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      if (!session) {
        Alert.alert('Not Logged In', 'Please sign in first.');
        return;
      }
      const res = await fetch(`${apiUrl}/api/notifications/pairing/same-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          device_name: 'Expo Go',
        }),
      });
      const raw = await res.clone().text();
      let json: any;
      try {
        json = JSON.parse(raw);
      } catch {
        throw new Error(`Server returned: ${raw.slice(0, 100)}`);
      }
      if (json.paired) {
        await SecureStore.setItemAsync('zorabi_paired', 'true');
        setIsPaired(true);
        Alert.alert('Paired!', 'Your mobile is now linked to the web dashboard.');
      } else {
        Alert.alert('Pairing Failed', json.error || 'Could not pair device.');
      }
    } catch (err: any) {
      Alert.alert('Pairing Failed', err.message || 'Network error');
    } finally {
      setQuickPairing(false);
    }
  };

  const claimPairingCode = async () => {
    const code = pairCode.trim();
    if (!code) {
      Alert.alert('Missing Code', 'Enter the pairing code shown on the web dashboard.');
      return;
    }
    setClaimingCode(true);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      if (!session) { Alert.alert('Not Logged In', 'Please sign in first.'); return; }
      const res = await fetch(`${apiUrl}/api/notifications/pairing/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ code, device_name: 'Expo Go' }),
      });
      const raw = await res.clone().text();
      let json: any;
      try { json = JSON.parse(raw); } catch { throw new Error(`Server: ${raw.slice(0, 100)}`); }
      if (json.paired) {
        await SecureStore.setItemAsync('zorabi_paired', 'true');
        setIsPaired(true);
        setPairCode('');
        Alert.alert('Paired!', 'Device linked to web dashboard.');
      } else {
        Alert.alert('Failed', json.error || 'Could not pair.');
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Network error');
    } finally {
      setClaimingCode(false);
    }
  };

  const handleTestPush = async () => {
    setSendingTest(true);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      if (!session) { Alert.alert('Not Logged In', 'Please sign in first.'); return; }
      const res = await fetch(`${apiUrl}/api/notifications/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ title: 'Test from Mobile', body: 'Pairing is working!', category: 'system', priority: 'high' }),
      });
      const raw = await res.clone().text();
      let json: any;
      try { json = JSON.parse(raw); } catch { throw new Error(`Server: ${raw.slice(0, 100)}`); }
      if (json.dispatched > 0) {
        Alert.alert('Test Sent', `Notification delivered to ${json.dispatched} device(s).`);
      } else if (json.notification_id) {
        Alert.alert('Sent', 'Notification created. You should see it as an in-app banner.');
      } else {
        Alert.alert('Failed', json.detail || json.error || 'Could not create notification.');
      }
    } catch (err: any) {
      Alert.alert('Test Failed', err.message || 'Network error');
    } finally {
      setSendingTest(false);
    }
  };

  const handleUnpair = async () => {
    try {
      const session = (await supabase.auth.getSession()).data.session;
      if (session) {
        await fetch(`${apiUrl}/api/notifications/pairing/unpair`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        });
      }
    } catch {}
    try {
      await SecureStore.deleteItemAsync('zorabi_paired');
    } catch {}
    setIsPaired(false);
    Alert.alert('Unpaired', 'Device disconnected from web dashboard.');
  };

  const handleSignOut = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: signOut,
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <Text style={styles.title}>Settings</Text>

        {/* Profile Card */}
        <View style={styles.profileCard}>
          <View style={styles.profileAvatar}>
            <Text style={styles.profileInitial}>{initial}</Text>
          </View>
          <View style={styles.profileInfo}>
            <Text style={styles.profileName}>{email.split('@')[0]}</Text>
            <Text style={styles.profileEmail}>{email}</Text>
          </View>
          <View style={[styles.pairedBadge, !isPaired && styles.pairedBadgeInactive]}>
            <View style={[styles.pairedDot, !isPaired && styles.pairedDotInactive]} />
            <Text style={[styles.pairedText, !isPaired && styles.pairedTextInactive]}>
              {isPaired ? 'Paired' : 'Not Paired'}
            </Text>
          </View>
        </View>

        {/* Pairing Section */}
        <Text style={styles.sectionLabel}>Pair Device</Text>

        {isPaired ? (
          <View style={styles.pairedCard}>
            <View style={styles.pairedHeader}>
              <Ionicons name="checkmark-circle" size={24} color="#065F46" />
              <View>
                <Text style={styles.pairedTitle}>Connected</Text>
                <Text style={styles.pairedSubtitle}>Mobile paired with web dashboard</Text>
              </View>
            </View>
            <View style={styles.pairedActions}>
              <TouchableOpacity
                style={styles.testButton}
                onPress={handleTestPush}
                disabled={sendingTest}
                activeOpacity={0.85}
              >
                {sendingTest ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="paper-plane" size={16} color="#fff" />
                    <Text style={styles.testButtonText}>Test</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.unpairButton}
                onPress={handleUnpair}
                activeOpacity={0.85}
              >
                <Text style={styles.unpairText}>Unpair</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <>
            {/* Quick Pair (same email) */}
            <TouchableOpacity
              style={styles.quickPairButton}
              onPress={handleQuickPair}
              disabled={quickPairing}
              activeOpacity={0.85}
            >
              {quickPairing ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="link-outline" size={20} color="#fff" />
              )}
              <Text style={styles.quickPairText}>
                {quickPairing ? 'Pairing...' : 'Quick Pair (same email)'}
              </Text>
            </TouchableOpacity>

            {/* Manual code entry */}
            <View style={styles.codeEntryCard}>
              <Text style={styles.codeEntryLabel}>
                Or enter pairing code from web dashboard
              </Text>
              <View style={styles.codeRow}>
                <TextInput
                  style={styles.codeInput}
                  value={pairCode}
                  onChangeText={setPairCode}
                  placeholder="e.g. A3F8C2"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="characters"
                  maxLength={6}
                />
                <TouchableOpacity
                  style={styles.claimButton}
                  onPress={claimPairingCode}
                  disabled={claimingCode || !pairCode.trim()}
                  activeOpacity={0.85}
                >
                  {claimingCode ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.claimButtonText}>Pair</Text>
                  )}
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                onPress={() => router.push('/(auth)/scan')}
                activeOpacity={0.85}
              >
                <Text style={styles.scanLink}>Scan QR instead</Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        {/* Notification Preferences */}
        <Text style={styles.sectionLabel}>Notifications</Text>
        <View style={styles.settingsCard}>
          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Ionicons name="heart-outline" size={18} color={Colors.status.danger} />
              <View>
                <Text style={styles.settingTitle}>Heart Rate Alerts</Text>
                <Text style={styles.settingDesc}>Alert when HR {'<'} 50 or {'>'} 110 bpm</Text>
              </View>
            </View>
            <Switch
              value={hrAlerts}
              onValueChange={(v) => { setHrAlerts(v); handleToggle('vital_alerts', v); }}
              trackColor={{ false: '#D4D4D8', true: Colors.brand[200] }}
              thumbColor={hrAlerts ? Colors.brand[500] : '#F4F4F5'}
              disabled={loadingPrefs}
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Ionicons name="water-outline" size={18} color={Colors.status.info} />
              <View>
                <Text style={styles.settingTitle}>SpO2 Warnings</Text>
                <Text style={styles.settingDesc}>Alert when oxygen {'<'} 95%</Text>
              </View>
            </View>
            <Switch
              value={spo2Alerts}
              onValueChange={(v) => { setSpo2Alerts(v); handleToggle('medication_reminders', v); }}
              trackColor={{ false: '#D4D4D8', true: Colors.brand[200] }}
              thumbColor={spo2Alerts ? Colors.brand[500] : '#F4F4F5'}
              disabled={loadingPrefs}
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Ionicons name="document-text-outline" size={18} color={Colors.status.success} />
              <View>
                <Text style={styles.settingTitle}>Daily Reports</Text>
                <Text style={styles.settingDesc}>Receive a daily health summary</Text>
              </View>
            </View>
            <Switch
              value={dailyReports}
              onValueChange={(v) => { setDailyReports(v); handleToggle('app_notifications', v); }}
              trackColor={{ false: '#D4D4D8', true: Colors.brand[200] }}
              thumbColor={dailyReports ? Colors.brand[500] : '#F4F4F5'}
              disabled={loadingPrefs}
            />
          </View>
        </View>

        {/* About */}
        <Text style={styles.sectionLabel}>About</Text>
        <View style={styles.settingsCard}>
          <View style={styles.aboutRow}>
            <Text style={styles.aboutLabel}>App Version</Text>
            <Text style={styles.aboutValue}>1.0.0</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.aboutRow}>
            <Text style={styles.aboutLabel}>Platform</Text>
            <Text style={styles.aboutValue}>ZorabiHealth</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.aboutRow}>
            <Text style={styles.aboutLabel}>Backend</Text>
            <Text style={styles.aboutValue}>Supabase</Text>
          </View>
        </View>

        {/* Sign Out */}
        <TouchableOpacity
          style={styles.signOutButton}
          onPress={handleSignOut}
          activeOpacity={0.85}
        >
          <Ionicons name="log-out-outline" size={20} color={Colors.status.danger} />
          <Text style={styles.signOutText}>Sign Out</Text>
        </TouchableOpacity>

        <Text style={styles.footerText}>
          © 2025 ZorabiHealth · Clinical Intelligence Platform
        </Text>
        <Text style={styles.debugUrl}>{apiUrl}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scrollContent: { padding: 20, paddingBottom: 48 },
  title: {
    fontSize: 26,
    fontWeight: '900',
    color: Colors.text.primary,
    letterSpacing: -0.5,
    marginBottom: 24,
  },
  // Profile
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: Colors.surface,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    marginBottom: 28,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  profileAvatar: {
    width: 50,
    height: 50,
    borderRadius: 16,
    backgroundColor: Colors.brand[500],
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileInitial: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '800',
  },
  profileInfo: { flex: 1 },
  profileName: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.text.primary,
    textTransform: 'capitalize',
  },
  profileEmail: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.text.tertiary,
    marginTop: 2,
  },
  pairedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ECFDF5',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  pairedBadgeInactive: {
    backgroundColor: '#FEF2F2',
  },
  pairedDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.status.success,
  },
  pairedDotInactive: {
    backgroundColor: Colors.status.danger,
  },
  pairedText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#065F46',
  },
  pairedTextInactive: {
    color: '#991B1B',
  },
  settingsCard: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 4,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    marginBottom: 28,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  settingInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  settingTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text.primary,
  },
  settingDesc: {
    fontSize: 11,
    fontWeight: '500',
    color: Colors.text.tertiary,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.surfaceBorder,
    marginHorizontal: 16,
  },
  // About
  aboutRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  aboutLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text.secondary,
  },
  aboutValue: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text.primary,
  },
  // Pair Device
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.text.tertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  // Quick Pair (Same Email)
  quickPairButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#065F46',
    borderRadius: 16,
    paddingVertical: 16,
    marginBottom: 12,
  },
  quickPairText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#fff',
  },
  // Manual code entry
  codeEntryCard: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    marginBottom: 28,
  },
  codeEntryLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text.secondary,
    marginBottom: 10,
    textAlign: 'center',
  },
  codeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  codeInput: {
    flex: 1,
    height: 48,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 16,
    fontSize: 18,
    fontWeight: '800',
    color: Colors.text.primary,
    letterSpacing: 4,
    textAlign: 'center',
  },
  claimButton: {
    height: 48,
    paddingHorizontal: 24,
    backgroundColor: Colors.brand[500],
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  claimButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#fff',
  },
  scanLink: {
    textAlign: 'center',
    marginTop: 12,
    fontSize: 12,
    fontWeight: '600',
    color: Colors.brand[500],
  },
  // Paired state
  pairedCard: {
    backgroundColor: '#ECFDF5',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    marginBottom: 28,
  },
  pairedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pairedTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#065F46',
  },
  pairedSubtitle: {
    fontSize: 12,
    fontWeight: '500',
    color: '#047857',
    marginTop: 2,
  },
  pairedActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  testButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#065F46',
    borderRadius: 14,
    paddingVertical: 12,
  },
  testButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
  unpairButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    borderRadius: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  unpairText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#991B1B',
  },
  // Sign Out
  signOutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderRadius: 16,
    paddingVertical: 16,
    borderWidth: 1,
    borderColor: '#FECACA',
    marginBottom: 24,
  },
  signOutText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.status.danger,
  },
  // Footer
  footerText: {
    textAlign: 'center',
    fontSize: 11,
    color: Colors.text.tertiary,
    fontWeight: '500',
  },
  debugUrl: {
    textAlign: 'center',
    fontSize: 9,
    color: '#94A3B8',
    fontWeight: '400',
    marginTop: 4,
  },
});
