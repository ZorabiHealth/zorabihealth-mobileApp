import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { Colors } from '../../constants/Colors';
import { Ionicons } from '@expo/vector-icons';
import * as Device from 'expo-device';

const { width } = Dimensions.get('window');
const SCAN_AREA = width * 0.65;

function getDeviceName(): string {
  const brand = Device.brand || '';
  const modelName = Device.modelName || '';
  const deviceName = (Device as any).deviceName || '';
  return deviceName || `${brand} ${modelName}`.trim() || 'Android Device';
}

export default function ScanScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const router = useRouter();
  const processingRef = useRef(false);

  const handleBarCodeScanned = async ({ data }: { data: string }) => {
    if (scanned || processingRef.current) return;
    processingRef.current = true;
    setScanned(true);
    setProcessing(true);
    setStatusText('Parsing QR code...');

    try {
      if (!data.startsWith('zorabihealth://')) {
        Alert.alert('Invalid QR', 'Not a ZorabiHealth pairing QR. Tap Scan Again.', [
          { text: 'Scan Again', onPress: () => { setScanned(false); setProcessing(false); processingRef.current = false; setStatusText(''); } },
        ]);
        return;
      }

      const url = new URL(data);
      const code = url.searchParams.get('c');
      if (!code) {
        Alert.alert('Invalid QR', 'Missing pairing code in QR. Tap Scan Again.', [
          { text: 'Scan Again', onPress: () => { setScanned(false); setProcessing(false); processingRef.current = false; setStatusText(''); } },
        ]);
        return;
      }

      setStatusText('Signing in...');
      const { data: { session: s } } = await supabase.auth.refreshSession();
      const session = s || (await supabase.auth.getSession()).data.session;
      if (!session) {
        Alert.alert('Not Logged In', 'Please sign in first, then scan the QR code.', [
          { text: 'Go to Login', onPress: () => router.replace('/(auth)/login') },
        ]);
        return;
      }

      setStatusText('Getting device info...');
      const deviceName = getDeviceName();

      const apiUrl = process.env.EXPO_PUBLIC_API_URL || 'https://zorabihealth.vercel.app';

      setStatusText('Pairing device...');
      const response = await fetch(`${apiUrl}/api/notifications/pairing/claim`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          code,
          device_name: deviceName,
        }),
      });

      const result = await response.json();
      if (!response.ok || !result.paired) {
        throw new Error(result.error || 'Pairing failed');
      }

      setStatusText('Paired!');
      try {
        const SecureStore = await import('expo-secure-store');
        await SecureStore.setItemAsync('zorabi_paired', 'true');
      } catch {}

      Alert.alert('Paired Successfully', `Your device "${deviceName}" is now linked.`, [
        { text: 'OK', onPress: () => router.replace('/(tabs)') },
      ]);
    } catch (err: any) {
      Alert.alert('Pairing Failed', err.message || 'Could not complete pairing.', [
        { text: 'Try Again', onPress: () => { setScanned(false); setProcessing(false); processingRef.current = false; setStatusText(''); } },
      ]);
    }
  };

  if (!permission) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={Colors.brand[500]} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.permissionContainer}>
        <View style={styles.permissionCard}>
          <View style={styles.permissionIcon}>
            <Ionicons name="camera-outline" size={40} color={Colors.brand[500]} />
          </View>
          <Text style={styles.permissionTitle}>Camera Access Required</Text>
          <Text style={styles.permissionBody}>
            ZorabiHealth needs your camera to scan the pairing QR code from your web dashboard.
          </Text>
          <TouchableOpacity
            style={styles.grantButton}
            onPress={requestPermission}
            activeOpacity={0.85}
          >
            <Ionicons name="shield-checkmark-outline" size={18} color="#fff" />
            <Text style={styles.grantText}>Grant Permission</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.backLink}
            onPress={() => router.back()}
          >
            <Text style={styles.backLinkText}>Go back to login</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={scanned ? undefined : handleBarCodeScanned}
      />

      <View style={styles.overlay}>
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.topTitle}>Scan Pairing QR</Text>
          <View style={{ width: 40 }} />
        </View>

        <View style={styles.scanAreaContainer}>
          <View style={styles.scanFrame}>
            <View style={[styles.corner, styles.cornerTL]} />
            <View style={[styles.corner, styles.cornerTR]} />
            <View style={[styles.corner, styles.cornerBL]} />
            <View style={[styles.corner, styles.cornerBR]} />
          </View>
        </View>

        <View style={styles.bottomBar}>
          {processing ? (
            <View style={styles.processingCard}>
              <ActivityIndicator color={Colors.brand[500]} size="small" />
              <Text style={styles.processingText}>{statusText}</Text>
            </View>
          ) : (
            <View style={styles.instructionCard}>
              <Ionicons name="information-circle-outline" size={20} color={Colors.brand[500]} />
              <Text style={styles.instructionText}>
                Already logged in with the same email on web? Your device is <Text style={{ fontWeight: '700', color: '#065F46' }}>auto-paired</Text> — no QR needed. Use this QR only to link to a <Text style={{ fontWeight: '700' }}>different clinician's account</Text>.
              </Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  permissionContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
    padding: 24,
  },
  permissionCard: {
    backgroundColor: Colors.surface,
    borderRadius: 24,
    padding: 32,
    alignItems: 'center',
    width: '100%',
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
  },
  permissionIcon: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: Colors.brand[50],
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  permissionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.text.primary,
    marginBottom: 8,
  },
  permissionBody: {
    fontSize: 14,
    color: Colors.text.secondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  grantButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.brand[500],
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 14,
    shadowColor: Colors.brand[500],
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  grantText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  backLink: { marginTop: 18 },
  backLinkText: { color: Colors.brand[500], fontWeight: '600', fontSize: 14 },
  overlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 56,
    paddingHorizontal: 20,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  topTitle: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '700',
  },
  scanAreaContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanFrame: {
    width: SCAN_AREA,
    height: SCAN_AREA,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: Colors.brand[400],
    borderWidth: 3,
  },
  cornerTL: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 8 },
  cornerTR: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 8 },
  cornerBL: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 8 },
  cornerBR: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 8 },
  bottomBar: {
    paddingHorizontal: 24,
    paddingBottom: 48,
    gap: 12,
  },
  instructionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: 16,
    padding: 16,
  },
  instructionText: {
    flex: 1,
    fontSize: 13,
    color: Colors.text.secondary,
    lineHeight: 18,
    fontWeight: '500',
  },
  processingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: 16,
    padding: 16,
  },
  processingText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.brand[500],
  },
});
