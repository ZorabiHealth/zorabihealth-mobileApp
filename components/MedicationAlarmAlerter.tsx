import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Vibration,
  Animated,
  ScrollView,
  AppState,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth-context';
import { Colors } from '../constants/Colors';

import {
  buildScheduleFromRemote,
  saveAlarmSchedule,
  loadAlarmSchedule,
  scheduleLocalAlarm,
  cancelLocalAlarm,
  saveMedicationCache,
  queueOfflineAction,
  syncOfflineQueue,
} from '../lib/alarm-queue';

interface Medication {
  id: string;
  name: string;
  dosage: string;
  scheduled_times: string[];
  current_stock: number;
}

interface MedicationLog {
  id: string;
  medication_id: string;
  status: string;
  scheduled_at: string;
  snoozed_until: string | null;
}

export default function MedicationAlarmAlerter() {
  const { user } = useAuth();
  const [activeAlarms, setActiveAlarms] = useState<{ med: Medication; time: string; logId?: string }[]>([]);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const checkAlarmsRef = useRef<(() => Promise<void>) | null>(null);
  const channelsRef = useRef<{ unsubscribe: () => void }[]>([]);

  // Listen for incoming push notifications
  useEffect(() => {
    if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;

    let notifListener: { remove: () => void } | null = null;

    const setup = async () => {
      try {
        const Notifications = await import('expo-notifications');
        if (typeof Notifications.addNotificationReceivedListener === 'function') {
          notifListener = Notifications.addNotificationReceivedListener((notification) => {
            const data = notification.request.content.data;
            if (data?.category === 'medication' && user?.id) {
              checkAlarmsRef.current?.();
            }
          });
        }
      } catch (e) {
        console.warn('[Alarm] Push listener not available:', e);
      }
    };
    setup();

    return () => {
      notifListener?.remove();
    };
  }, [user?.id]);

  // Sync offline queue + recheck when app foregrounds
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncOfflineQueue();
        if (user?.id) checkAlarmsRef.current?.();
      }
    });
    return () => sub.remove();
  }, [user?.id]);

  // Pulse animation
  useEffect(() => {
    let animation: Animated.CompositeAnimation | null = null;

    if (activeAlarms.length > 0) {
      animation = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.25,
            duration: 600,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 600,
            useNativeDriver: true,
          }),
        ])
      );
      animation.start();

      Vibration.vibrate([0, 500, 250, 500], true);
    } else {
      pulseAnim.setValue(1);
      Vibration.cancel();
    }

    return () => {
      if (animation) animation.stop();
      Vibration.cancel();
    };
  }, [activeAlarms.length]);

  // Fetch data, build local schedule, schedule local notifications
  const refreshSchedule = useCallback(async () => {
    if (!user?.id) return;

    try {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);

      const { data: meds } = await supabase
        .from('medications')
        .select('id, name, dosage, scheduled_times, current_stock')
        .eq('user_id', user.id)
        .eq('is_active', true);

      if (!meds) return;
      await saveMedicationCache(meds);

      const { data: logs } = await supabase
        .from('medication_logs')
        .select('id, medication_id, status, scheduled_at, snoozed_until')
        .gte('scheduled_at', startOfDay.toISOString());

      const schedule = buildScheduleFromRemote(meds, logs || []);
      await saveAlarmSchedule(schedule);

      // Schedule local notifications for future slots
      const updated = await Promise.all(
        schedule.map(async (entry) => {
          if (entry.status !== 'scheduled') return entry;
          const notifId = await scheduleLocalAlarm(entry);
          return { ...entry, local_notification_id: notifId };
        })
      );
      await saveAlarmSchedule(updated);
    } catch (e) {
      console.warn('[Alarm] refreshSchedule failed:', e);
    }
  }, [user?.id]);

  const checkAlarms = useCallback(async () => {
    if (!user?.id) return;

    try {
      // Try local schedule first for offline resilience
      let schedule = await loadAlarmSchedule();

      if (schedule.length === 0) {
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);

        const { data: meds } = await supabase
          .from('medications')
          .select('id, name, dosage, scheduled_times, current_stock')
          .eq('user_id', user.id)
          .eq('is_active', true);

        const { data: logs } = await supabase
          .from('medication_logs')
          .select('id, medication_id, status, scheduled_at, snoozed_until')
          .gte('scheduled_at', startOfDay.toISOString());

        schedule = buildScheduleFromRemote(meds || [], logs || []);
        await saveAlarmSchedule(schedule);
      }

      const now = new Date();
      const triggered: { med: Medication; time: string; logId?: string }[] = [];

      for (const entry of schedule) {
        if (entry.status === 'taken') continue;

        const [hours, minutes] = entry.scheduled_time.split(':').map(Number);
        const scheduledDate = new Date();
        scheduledDate.setHours(hours, minutes, 0, 0);

        if (now <= scheduledDate) continue;

        if (entry.status === 'snoozed' && entry.snoozed_until) {
          if (new Date(entry.snoozed_until) > now) continue;
        }

        triggered.push({
          med: {
            id: entry.medication_id,
            name: entry.medication_name,
            dosage: entry.dosage,
            scheduled_times: [entry.scheduled_time],
            current_stock: entry.current_stock,
          },
          time: entry.scheduled_time,
          logId: entry.log_id ?? undefined,
        });
      }

      setActiveAlarms(triggered);
    } catch (err) {
      console.error('[Alarm Check] Failed:', err);
    }
  }, [user?.id]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && user?.id) {
        refreshSchedule().then(checkAlarms);
      }
    });
    return () => sub.remove();
  }, [user?.id, refreshSchedule, checkAlarms]);

  // Subscribe to Realtime + init local schedule
  useEffect(() => {
    checkAlarmsRef.current = checkAlarms as () => Promise<void>;
    if (!user) {
      setActiveAlarms([]);
      Vibration.cancel();
      return;
    }

    refreshSchedule().then(checkAlarms);

    const intervalId = setInterval(() => {
      checkAlarms();
    }, 30_000);

    const logsChannel = supabase
      .channel(`mobile-med-logs-${user.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'medication_logs',
      }, () => {
        refreshSchedule().then(checkAlarms);
      })
      .subscribe();

    const medsChannel = supabase
      .channel(`mobile-meds-${user.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'medications',
        filter: `user_id=eq.${user.id}`,
      }, () => {
        refreshSchedule().then(checkAlarms);
      })
      .subscribe();

    channelsRef.current = [logsChannel, medsChannel];

    // Sync pending offline actions on mount
    syncOfflineQueue();

    return () => {
      clearInterval(intervalId);
      logsChannel.unsubscribe();
      medsChannel.unsubscribe();
      Vibration.cancel();
    };
  }, [user]);

  const handleTakeNow = async (alarm: { med: Medication; time: string; logId?: string }) => {
    if (!user?.id) return;

    const now = new Date();
    const [hours, minutes] = alarm.time.split(':').map(Number);
    const scheduledTime = new Date();
    scheduledTime.setHours(hours, minutes, 0, 0);

    // Cancel any scheduled local notification for this slot
    const schedule = await loadAlarmSchedule();
    const entry = schedule.find(
      (e) => e.medication_id === alarm.med.id && e.scheduled_time === alarm.time
    );
    if (entry?.local_notification_id) {
      await cancelLocalAlarm(entry.local_notification_id);
    }

    const updateLocal = async () => {
      const updated = schedule.map((e) => {
        if (e.medication_id === alarm.med.id && e.scheduled_time === alarm.time) {
          return { ...e, status: 'taken' as const };
        }
        return e;
      });
      await saveAlarmSchedule(updated);
      await checkAlarms();
    };

    try {
      if (alarm.logId) {
        const { error } = await supabase
          .from('medication_logs')
          .update({
            status: 'taken',
            taken_at: now.toISOString(),
            snoozed_until: null,
            note: 'Confirmed taken from Mobile Device Alarm',
          })
          .eq('id', alarm.logId);

        if (error) throw error;
      } else {
        const payload = {
          medication_id: alarm.med.id,
          medication_name: alarm.med.name,
          scheduled_at: scheduledTime.toISOString(),
          taken_at: now.toISOString(),
          status: 'taken',
          dose: alarm.med.dosage,
          note: 'Logged taken from Mobile Device Alarm',
        };

        const { error } = await supabase.from('medication_logs').insert(payload);
        if (error) {
          await queueOfflineAction({ table: 'medication_logs', action: 'insert', payload });
        }
      }

      const newStock = Math.max(0, alarm.med.current_stock - 1);
      const { error: stockErr } = await supabase
        .from('medications')
        .update({ current_stock: newStock })
        .eq('id', alarm.med.id);

      if (stockErr) {
        await queueOfflineAction({
          table: 'medications',
          action: 'update',
          payload: { id: alarm.med.id, current_stock: newStock },
        });
      }

      await updateLocal();
    } catch (e) {
      await queueOfflineAction({
        table: 'medication_logs',
        action: alarm.logId ? 'update' : 'insert',
        payload: alarm.logId
          ? { id: alarm.logId, status: 'taken', taken_at: now.toISOString(), snoozed_until: null }
          : {
              medication_id: alarm.med.id,
              medication_name: alarm.med.name,
              scheduled_at: scheduledTime.toISOString(),
              taken_at: now.toISOString(),
              status: 'taken',
              dose: alarm.med.dosage,
            },
      });
      await updateLocal();
    }
  };

  const handleSnooze = async (alarm: { med: Medication; time: string; logId?: string }) => {
    if (!user?.id) return;

    const [hours, minutes] = alarm.time.split(':').map(Number);
    const scheduledTime = new Date();
    scheduledTime.setHours(hours, minutes, 0, 0);
    const snoozeUntil = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // Cancel existing local notification and reschedule
    const schedule = await loadAlarmSchedule();
    const entry = schedule.find(
      (e) => e.medication_id === alarm.med.id && e.scheduled_time === alarm.time
    );
    if (entry?.local_notification_id) {
      await cancelLocalAlarm(entry.local_notification_id);
    }

    // Schedule a new local notification for 10 min from now
    const snoozeEntry = {
      ...entry!,
      status: 'snoozed' as const,
      snoozed_until: snoozeUntil,
      scheduled_time: new Date(Date.now() + 10 * 60 * 1000)
        .toISOString()
        .split('T')[1]
        ?.slice(0, 5) || alarm.time,
    };
    const newNotifId = await scheduleLocalAlarm(snoozeEntry);

    const updateLocal = async () => {
      const updated = schedule.map((e) => {
        if (e.medication_id === alarm.med.id && e.scheduled_time === alarm.time) {
          return {
            ...e,
            status: 'snoozed' as const,
            snoozed_until: snoozeUntil,
            local_notification_id: newNotifId,
          };
        }
        return e;
      });
      await saveAlarmSchedule(updated);
      await checkAlarms();
    };

    try {
      if (alarm.logId) {
        const { error } = await supabase
          .from('medication_logs')
          .update({
            status: 'snoozed',
            snoozed_until: snoozeUntil,
            note: 'Snoozed 10m from Mobile Device Alarm',
          })
          .eq('id', alarm.logId);
        if (error) throw error;
      } else {
        const payload = {
          medication_id: alarm.med.id,
          medication_name: alarm.med.name,
          scheduled_at: scheduledTime.toISOString(),
          status: 'snoozed',
          snoozed_until: snoozeUntil,
          dose: alarm.med.dosage,
          note: 'Snoozed 10m from Mobile Device Alarm',
        };
        const { error } = await supabase.from('medication_logs').insert(payload);
        if (error) {
          await queueOfflineAction({ table: 'medication_logs', action: 'insert', payload });
        }
      }

      await updateLocal();
    } catch (e) {
      await queueOfflineAction({
        table: 'medication_logs',
        action: alarm.logId ? 'update' : 'insert',
        payload: alarm.logId
          ? { id: alarm.logId, status: 'snoozed', snoozed_until: snoozeUntil }
          : {
              medication_id: alarm.med.id,
              medication_name: alarm.med.name,
              scheduled_at: scheduledTime.toISOString(),
              status: 'snoozed',
              snoozed_until: snoozeUntil,
              dose: alarm.med.dosage,
            },
      });
      await updateLocal();
    }
  };

  if (activeAlarms.length === 0) return null;

  return (
    <Modal visible={true} transparent={true} animationType="fade">
      <View style={styles.overlay}>
        <View style={styles.modalCard}>
          {/* Pulsing alarm warning icon */}
          <Animated.View style={[styles.iconContainer, { transform: [{ scale: pulseAnim }] }]}>
            <View style={styles.pingEffect} />
            <Ionicons name="alarm" size={42} color={Colors.status.danger} />
          </Animated.View>

          <Text style={styles.title}>Medication Reminder</Text>
          <Text style={styles.subtitle}>
            Please take your scheduled medication doses now to maintain adherence:
          </Text>

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {activeAlarms.map((alarm, idx) => (
              <View key={idx} style={styles.alarmItem}>
                <View style={styles.alarmInfo}>
                  <Text style={styles.medName}>{alarm.med.name}</Text>
                  <Text style={styles.medDetails}>
                    {alarm.med.dosage} · Scheduled at {alarm.time}
                  </Text>
                </View>
                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.btn, styles.snoozeBtn]}
                    onPress={() => handleSnooze(alarm)}
                  >
                    <Ionicons name="time" size={18} color="#D97706" />
                    <Text style={styles.snoozeBtnText}>Snooze</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.btn, styles.takeBtn]}
                    onPress={() => handleTakeNow(alarm)}
                  >
                    <Ionicons name="checkmark-circle" size={18} color="#fff" />
                    <Text style={styles.takeBtnText}>Take</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </ScrollView>

          <View style={styles.syncBadge}>
            <View style={styles.syncDot} />
            <Text style={styles.syncText}>Synchronized Live Companion Alarm</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#fff',
    borderRadius: 36,
    padding: 28,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.15,
    shadowRadius: 24,
    elevation: 8,
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: 28,
    backgroundColor: '#FEF2F2',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#FEE2E2',
  },
  pingEffect: {
    ...StyleSheet.absoluteFill,
    borderRadius: 28,
    backgroundColor: Colors.status.danger,
    opacity: 0.15,
  },
  title: {
    fontSize: 20,
    fontWeight: '900',
    color: Colors.text.primary,
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text.tertiary,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
    paddingHorizontal: 8,
  },
  list: {
    width: '100%',
    maxHeight: 200,
    marginTop: 20,
    backgroundColor: '#F8FAFC',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  listContent: {
    padding: 12,
  },
  alarmItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  alarmInfo: {
    flex: 1,
  },
  medName: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.text.primary,
  },
  medDetails: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.text.tertiary,
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  snoozeBtn: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  snoozeBtnText: {
    color: '#D97706',
    fontSize: 11,
    fontWeight: '700',
  },
  takeBtn: {
    backgroundColor: Colors.status.success,
    borderColor: Colors.status.success,
  },
  takeBtnText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
  syncBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 20,
    backgroundColor: '#ECFDF5',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  syncDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.status.success,
  },
  syncText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#065F46',
  },
});
