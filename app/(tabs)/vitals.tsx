import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  Switch,
  Alert,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Pedometer } from 'expo-sensors';
import { useAuth } from '../../lib/auth-context';
import { supabase } from '../../lib/supabase';
import { Colors } from '../../constants/Colors';

interface SleepSession {
  id: string;
  date: string;
  duration: number;
  efficiency: number;
  deep_minutes: number;
  rem_minutes: number;
  light_minutes: number;
  awake_minutes: number;
  average_hr: number | null;
}

interface DailySteps {
  id: string;
  date: string;
  steps: number;
  calories: number;
  distance_km: number;
  active_minutes: number;
}

interface WearableAlarm {
  id: string;
  time: string;
  label: string;
  enabled: boolean;
  repeat: string[];
  smart_wake: boolean;
  sound: string;
}

export default function VitalsScreen() {
  const { user } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [sleep, setSleep] = useState<SleepSession | null>(null);
  const [steps, setSteps] = useState<DailySteps | null>(null);
  const [alarms, setAlarms] = useState<WearableAlarm[]>([]);

  // Pedometer State
  const [pedometerAvailable, setPedometerAvailable] = useState(false);
  const [liveSteps, setLiveSteps] = useState(0);

  // New Alarm Form State
  const [newAlarmTime, setNewAlarmTime] = useState('');
  const [newAlarmLabel, setNewAlarmLabel] = useState('');
  const [showAddAlarm, setShowAddAlarm] = useState(false);

  // Sync steps count to Supabase database
  const syncStepsToDatabase = async (stepsCount: number) => {
    if (!user?.id) return;
    const today = new Date().toISOString().slice(0, 10);
    const calories = Math.round(stepsCount * 0.04);
    const distance_km = Number((stepsCount * 0.0008).toFixed(2));
    const active_minutes = Math.round(stepsCount / 100);

    const { error } = await supabase
      .from('daily_steps')
      .upsert(
        {
          user_id: user.id,
          date: today,
          steps: stepsCount,
          calories,
          distance_km,
          active_minutes,
        },
        { onConflict: 'user_id,date' }
      );

    if (error) {
      console.error('[Pedometer Sync] Upsert failed:', error);
    }
  };

  // Fetch all vital data & alarms
  const fetchVitals = useCallback(async () => {
    if (!user?.id) return;
    const uid = user.id;
    const today = new Date().toISOString().slice(0, 10);

    // Latest sleep session
    const { data: sleepData } = await supabase
      .from('sleep_sessions')
      .select('*')
      .eq('user_id', uid)
      .order('date', { ascending: false })
      .limit(1);

    if (sleepData?.[0]) setSleep(sleepData[0] as SleepSession);

    // Today's steps
    const { data: stepsData } = await supabase
      .from('daily_steps')
      .select('*')
      .eq('user_id', uid)
      .eq('date', today)
      .limit(1);

    if (stepsData?.[0]) {
      setSteps(stepsData[0] as DailySteps);
      setLiveSteps(stepsData[0].steps);
    } else {
      setSteps(null);
      setLiveSteps(0);
    }

    // Alarms
    const { data: alarmsData } = await supabase
      .from('wearable_alarms')
      .select('*')
      .eq('user_id', uid)
      .order('time', { ascending: true });

    if (alarmsData) setAlarms(alarmsData as WearableAlarm[]);
  }, [user]);

  // Setup Pedometer integration on mount
  useEffect(() => {
    let subscription: Pedometer.Subscription | null = null;

    const initPedometer = async () => {
      const isAvailable = await Pedometer.isAvailableAsync();
      setPedometerAvailable(isAvailable);

      if (isAvailable) {
        const permission = await Pedometer.requestPermissionsAsync();
        if (permission.granted) {
          // Fetch initial step count for today
          const start = new Date();
          start.setHours(0, 0, 0, 0);
          const end = new Date();

          try {
            const result = await Pedometer.getStepCountAsync(start, end);
            setLiveSteps(result.steps);
            await syncStepsToDatabase(result.steps);
          } catch (e) {
            console.warn('[Pedometer] Failed to query steps:', e);
          }

          // Watch steps dynamically
          subscription = Pedometer.watchStepCount((result) => {
            setLiveSteps((prev) => {
              const updated = prev + result.steps;
              syncStepsToDatabase(updated);
              return updated;
            });
          });
        }
      }
    };

    initPedometer();

    return () => {
      if (subscription) subscription.remove();
    };
  }, [user]);

  useEffect(() => {
    fetchVitals();
  }, [fetchVitals]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchVitals();
    setRefreshing(false);
  };

  // Turn Alarm Off / Trigger Wake-up Session Update
  const handleToggleAlarm = async (alarm: WearableAlarm, newStatus: boolean) => {
    if (!user?.id) return;

    // Update the alarm's toggle status
    const { error: alarmError } = await supabase
      .from('wearable_alarms')
      .update({ enabled: newStatus })
      .eq('id', alarm.id);

    if (alarmError) {
      Alert.alert('Error', 'Failed to update alarm status.');
      return;
    }

    // Refresh alarm list state
    setAlarms((prev) =>
      prev.map((a) => (a.id === alarm.id ? { ...a, enabled: newStatus } : a))
    );
  };

  // Add a new alarm
  const handleAddAlarm = async () => {
    if (!newAlarmTime.trim()) {
      Alert.alert('Required', 'Please enter a valid time (e.g., 07:30).');
      return;
    }

    const timeRegex = /^([0-9]|0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/;
    if (!timeRegex.test(newAlarmTime)) {
      Alert.alert('Invalid Format', 'Please enter time in HH:MM format (24-hour style).');
      return;
    }

    const { error } = await supabase.from('wearable_alarms').insert({
      user_id: user?.id,
      time: newAlarmTime,
      label: newAlarmLabel || 'Alarm',
      enabled: true,
      repeat: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      smart_wake: true,
      sound: 'Chime Chord',
    });

    if (!error) {
      setNewAlarmTime('');
      setNewAlarmLabel('');
      setShowAddAlarm(false);
      fetchVitals();
    } else {
      Alert.alert('Error', 'Could not create alarm.');
    }
  };

  // Delete alarm
  const handleDeleteAlarm = async (id: string) => {
    const { error } = await supabase.from('wearable_alarms').delete().eq('id', id);
    if (!error) {
      fetchVitals();
    } else {
      Alert.alert('Error', 'Failed to delete alarm.');
    }
  };

  // Calculate live values
  const calories = Math.round(liveSteps * 0.04);
  const distance = Number((liveSteps * 0.0008).toFixed(2));
  const activeMin = Math.round(liveSteps / 100);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.brand[500]}
          />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Vitals</Text>
          <Text style={styles.subtitle}>Health metrics from your wearable</Text>
        </View>

        {/* Steps / Activity Card */}
        <View style={styles.vitalCard}>
          <View style={styles.vitalHeader}>
            <View style={[styles.vitalIcon, { backgroundColor: '#FEF3C7' }]}>
              <Ionicons name="footsteps" size={22} color={Colors.status.warning} />
            </View>
            <View>
              <Text style={styles.vitalLabel}>Today's Activity</Text>
              <Text style={styles.vitalTime}>
                {new Date().toLocaleDateString('en-US', {
                  weekday: 'long',
                  month: 'short',
                  day: 'numeric',
                })}
              </Text>
            </View>
          </View>

          <View style={styles.vitalValueRow}>
            <Text style={styles.vitalValue}>{liveSteps.toLocaleString()}</Text>
            <Text style={styles.vitalUnit}>steps</Text>
            <View style={styles.sensorBadge}>
              <View
                style={[
                  styles.sensorDot,
                  { backgroundColor: pedometerAvailable ? Colors.status.success : Colors.status.warning },
                ]}
              />
              <Text style={styles.sensorText}>
                {pedometerAvailable ? 'Live Sensor Sync' : 'Wearable Cloud Sync'}
              </Text>
            </View>
          </View>

          <View style={styles.stepsGrid}>
            <View style={styles.stepsStat}>
              <Ionicons name="flame-outline" size={16} color={Colors.status.danger} />
              <Text style={styles.stepsStatValue}>{calories}</Text>
              <Text style={styles.stepsStatLabel}>kcal</Text>
            </View>
            <View style={styles.stepsStat}>
              <Ionicons name="map-outline" size={16} color={Colors.brand[500]} />
              <Text style={styles.stepsStatValue}>{distance}</Text>
              <Text style={styles.stepsStatLabel}>km</Text>
            </View>
            <View style={styles.stepsStat}>
              <Ionicons name="timer-outline" size={16} color={Colors.status.success} />
              <Text style={styles.stepsStatValue}>{activeMin}</Text>
              <Text style={styles.stepsStatLabel}>min</Text>
            </View>
          </View>
        </View>

        {/* Heart Rate Card */}
        <View style={styles.vitalCard}>
          <View style={styles.vitalHeader}>
            <View style={[styles.vitalIcon, { backgroundColor: '#FEF2F2' }]}>
              <Ionicons name="heart" size={22} color={Colors.status.danger} />
            </View>
            <View>
              <Text style={styles.vitalLabel}>Resting Heart Rate</Text>
              <Text style={styles.vitalTime}>Latest sleep session</Text>
            </View>
          </View>
          <View style={styles.vitalValueRow}>
            <Text style={styles.vitalValue}>{sleep?.average_hr ?? '—'}</Text>
            <Text style={styles.vitalUnit}>bpm</Text>
          </View>
          {sleep?.average_hr && (
            <View
              style={[
                styles.rangeBadge,
                {
                  backgroundColor:
                    sleep.average_hr >= 50 && sleep.average_hr <= 100
                      ? '#ECFDF5'
                      : '#FEF2F2',
                },
              ]}
            >
              <Ionicons
                name={
                  sleep.average_hr >= 50 && sleep.average_hr <= 100
                    ? 'checkmark-circle'
                    : 'warning'
                }
                size={14}
                color={
                  sleep.average_hr >= 50 && sleep.average_hr <= 100
                    ? Colors.status.success
                    : Colors.status.danger
                }
              />
              <Text
                style={[
                  styles.rangeText,
                  {
                    color:
                      sleep.average_hr >= 50 && sleep.average_hr <= 100
                        ? '#065F46'
                        : '#991B1B',
                  },
                ]}
              >
                {sleep.average_hr >= 50 && sleep.average_hr <= 100
                  ? 'Normal Range'
                  : 'Outside Normal Range'}
              </Text>
            </View>
          )}
        </View>

        {/* Sleep Card */}
        <View style={styles.vitalCard}>
          <View style={styles.vitalHeader}>
            <View style={[styles.vitalIcon, { backgroundColor: '#EDE9FE' }]}>
              <Ionicons name="moon" size={22} color="#7C3AED" />
            </View>
            <View>
              <Text style={styles.vitalLabel}>Sleep Companion</Text>
              <Text style={styles.vitalTime}>{sleep?.date ?? 'No sleep logs'}</Text>
            </View>
          </View>

          {sleep ? (
            <>
              <View style={styles.vitalValueRow}>
                <Text style={styles.vitalValue}>{sleep.duration.toFixed(1)}</Text>
                <Text style={styles.vitalUnit}>hrs</Text>
                <View style={styles.effBadge}>
                  <Text style={styles.effText}>{sleep.efficiency}% efficiency</Text>
                </View>
              </View>

              {/* Sleep stages breakdown */}
              <View style={styles.stagesRow}>
                <View style={styles.stageItem}>
                  <View style={[styles.stageDot, { backgroundColor: '#6366F1' }]} />
                  <Text style={styles.stageLabel}>Deep</Text>
                  <Text style={styles.stageValue}>{sleep.deep_minutes}m</Text>
                </View>
                <View style={styles.stageItem}>
                  <View style={[styles.stageDot, { backgroundColor: '#8B5CF6' }]} />
                  <Text style={styles.stageLabel}>REM</Text>
                  <Text style={styles.stageValue}>{sleep.rem_minutes}m</Text>
                </View>
                <View style={styles.stageItem}>
                  <View style={[styles.stageDot, { backgroundColor: '#A78BFA' }]} />
                  <Text style={styles.stageLabel}>Light</Text>
                  <Text style={styles.stageValue}>{sleep.light_minutes}m</Text>
                </View>
                <View style={styles.stageItem}>
                  <View style={[styles.stageDot, { backgroundColor: '#D4D4D8' }]} />
                  <Text style={styles.stageLabel}>Awake</Text>
                  <Text style={styles.stageValue}>{sleep.awake_minutes}m</Text>
                </View>
              </View>
            </>
          ) : (
            <Text style={styles.noData}>No sleep data. Turn off an alarm below to trigger wake sync.</Text>
          )}
        </View>

        {/* Alarms Management Card */}
        <View style={styles.vitalCard}>
          <View style={styles.alarmSectionHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="alarm-outline" size={22} color={Colors.brand[500]} />
              <Text style={styles.vitalLabel}>Wearable Alarms</Text>
            </View>
            <TouchableOpacity
              onPress={() => setShowAddAlarm(!showAddAlarm)}
              style={styles.addAlarmBtn}
            >
              <Ionicons name={showAddAlarm ? 'close' : 'add'} size={18} color="#fff" />
            </TouchableOpacity>
          </View>

          {/* Add Alarm Form */}
          {showAddAlarm && (
            <View style={styles.addAlarmForm}>
              <View style={styles.formRow}>
                <TextInput
                  style={styles.timeInput}
                  placeholder="07:00"
                  placeholderTextColor={Colors.text.tertiary}
                  value={newAlarmTime}
                  onChangeText={setNewAlarmTime}
                  maxLength={5}
                />
                <TextInput
                  style={styles.labelInput}
                  placeholder="Label (e.g. Wake Up)"
                  placeholderTextColor={Colors.text.tertiary}
                  value={newAlarmLabel}
                  onChangeText={setNewAlarmLabel}
                />
              </View>
              <TouchableOpacity style={styles.saveAlarmBtn} onPress={handleAddAlarm}>
                <Text style={styles.saveAlarmText}>Save Alarm</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Alarm list */}
          {alarms.length === 0 ? (
            <Text style={styles.noAlarms}>No alarms set. Create one above.</Text>
          ) : (
            alarms.map((alarm) => (
              <View key={alarm.id} style={styles.alarmRow}>
                <View style={styles.alarmLeft}>
                  <Text style={styles.alarmTime}>{alarm.time}</Text>
                  <Text style={styles.alarmLabel}>{alarm.label}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Switch
                    value={alarm.enabled}
                    onValueChange={(val) => handleToggleAlarm(alarm, val)}
                    trackColor={{ false: '#D4D4D8', true: Colors.brand[200] }}
                    thumbColor={alarm.enabled ? Colors.brand[500] : '#F4F4F5'}
                  />
                  <TouchableOpacity
                    onPress={() => handleDeleteAlarm(alarm.id)}
                    style={styles.deleteAlarmBtn}
                  >
                    <Ionicons name="trash-outline" size={16} color={Colors.status.danger} />
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scrollContent: { padding: 20, paddingBottom: 40 },
  // Header
  header: { marginBottom: 24 },
  title: {
    fontSize: 26,
    fontWeight: '900',
    color: Colors.text.primary,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text.tertiary,
    marginTop: 4,
  },
  // Cards
  vitalCard: {
    backgroundColor: Colors.surface,
    borderRadius: 22,
    padding: 20,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  vitalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  vitalIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  vitalLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text.primary,
  },
  vitalTime: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.text.tertiary,
    marginTop: 2,
  },
  vitalValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginBottom: 10,
  },
  vitalValue: {
    fontSize: 36,
    fontWeight: '900',
    color: Colors.text.primary,
    letterSpacing: -1.5,
  },
  vitalUnit: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.text.tertiary,
  },
  rangeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  rangeText: { fontSize: 12, fontWeight: '700' },
  // Sleep stages
  stagesRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 6,
  },
  stageItem: {
    flex: 1,
    backgroundColor: Colors.background,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
  },
  stageDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginBottom: 6,
  },
  stageLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: Colors.text.tertiary,
    marginBottom: 2,
  },
  stageValue: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.text.primary,
  },
  // Efficiency badge
  effBadge: {
    backgroundColor: '#EDE9FE',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginLeft: 8,
  },
  effText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#7C3AED',
  },
  // Steps
  stepsGrid: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  stepsStat: {
    flex: 1,
    backgroundColor: Colors.background,
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    gap: 4,
  },
  stepsStatValue: {
    fontSize: 18,
    fontWeight: '900',
    color: Colors.text.primary,
  },
  stepsStatLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.text.tertiary,
  },
  // Sensor badges
  sensorBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.background,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginLeft: 8,
  },
  sensorDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  sensorText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.text.secondary,
  },
  // Alarms Header
  alarmSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  addAlarmBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: Colors.brand[500],
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Alarms Form
  addAlarmForm: {
    backgroundColor: Colors.background,
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
  },
  formRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  timeInput: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 15,
    color: Colors.text.primary,
    fontWeight: '700',
    textAlign: 'center',
  },
  labelInput: {
    flex: 2,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 14,
    color: Colors.text.primary,
    fontWeight: '600',
  },
  saveAlarmBtn: {
    backgroundColor: Colors.brand[500],
    borderRadius: 10,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  saveAlarmText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  // Alarms list
  alarmRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.background,
  },
  alarmLeft: {
    flex: 1,
  },
  alarmTime: {
    fontSize: 22,
    fontWeight: '900',
    color: Colors.text.primary,
    letterSpacing: -0.5,
  },
  alarmLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text.tertiary,
    marginTop: 2,
  },
  deleteAlarmBtn: {
    padding: 8,
  },
  noAlarms: {
    fontSize: 13,
    color: Colors.text.tertiary,
    fontWeight: '500',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 8,
  },
  // No data
  noData: {
    fontSize: 13,
    color: Colors.text.tertiary,
    fontWeight: '500',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 12,
  },
  simulateStepsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF3C7',
    borderRadius: 12,
    paddingVertical: 10,
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  simulateStepsText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
});
