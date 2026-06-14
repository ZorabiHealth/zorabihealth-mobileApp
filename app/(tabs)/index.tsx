import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '../../lib/auth-context';
import { supabase } from '../../lib/supabase';
import { Colors } from '../../constants/Colors';

interface MedSummary {
  total: number;
  active: number;
  takenToday: number;
  missedToday: number;
}

interface TodayMedication {
  id: string;
  name: string;
  dosage: string;
  scheduled_time: string;
  status: 'taken' | 'pending' | 'missed';
  logId?: string;
  color: string;
  current_stock: number;
}

const COLOR_MAP: Record<string, string> = {
  blue: Colors.brand[500],
  red: Colors.status.danger,
  green: Colors.status.success,
  yellow: Colors.status.warning,
  purple: '#8B5CF6',
  pink: '#EC4899',
  orange: '#F97316',
};

export default function HomeScreen() {
  const { user, loginTime } = useAuth();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [meds, setMeds] = useState<MedSummary>({
    total: 0,
    active: 0,
    takenToday: 0,
    missedToday: 0,
  });
  const [greeting, setGreeting] = useState('');
  const [todaySchedule, setTodaySchedule] = useState<TodayMedication[]>([]);

  useEffect(() => {
    const hour = new Date().getHours();
    if (hour < 12) setGreeting('Good Morning');
    else if (hour < 17) setGreeting('Good Afternoon');
    else setGreeting('Good Evening');

    fetchDashboardData();
  }, [user]);

  const fetchDashboardData = async () => {
    if (!user?.id) return;
    try {
      // Fetch medications
      const { data: medications } = await supabase
        .from('medications')
        .select('*')
        .eq('user_id', user.id);

      const total = medications?.length ?? 0;
      const activeMeds = medications?.filter((m) => m.is_active) ?? [];
      const activeCount = activeMeds.length;

      // Fetch today's logs
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const { data: logs } = await supabase
        .from('medication_logs')
        .select('*')
        .gte('scheduled_at', todayStart.toISOString());

      const takenToday = logs?.filter((l) => l.status === 'taken').length ?? 0;
      const missedToday = logs?.filter((l) => l.status === 'missed').length ?? 0;

      setMeds({ total, active: activeCount, takenToday, missedToday });

      // Generate Today's Schedule Feed
      const scheduleList: TodayMedication[] = [];
      activeMeds.forEach((med) => {
        const times = med.scheduled_times || ['08:00'];
        times.forEach((time: string) => {
          // Find if there is a log matching this medication and date
          const matchingLog = logs?.find((log) => {
            if (log.medication_id !== med.id) return false;
            const logDate = new Date(log.scheduled_at);
            const hh = String(logDate.getHours()).padStart(2, '0');
            const mm = String(logDate.getMinutes()).padStart(2, '0');
            return `${hh}:${mm}` === time;
          });

          let status: 'taken' | 'pending' | 'missed' = 'pending';
          if (matchingLog) {
            status = matchingLog.status === 'taken' ? 'taken' : 'missed';
          } else {
            // Check if scheduled time has passed
            const [hours, minutes] = time.split(':').map(Number);
            const now = new Date();
            const scheduledDate = new Date();
            scheduledDate.setHours(hours, minutes, 0, 0);
            if (now > scheduledDate) {
              status = 'missed';
            }
          }

          scheduleList.push({
            id: med.id,
            name: med.name,
            dosage: med.dosage,
            scheduled_time: time,
            status,
            logId: matchingLog?.id,
            color: med.color || 'blue',
            current_stock: med.current_stock || 0,
          });
        });
      });

      // Sort by scheduled time
      scheduleList.sort((a, b) => a.scheduled_time.localeCompare(b.scheduled_time));
      setTodaySchedule(scheduleList);
    } catch (e) {
      console.error('[Home] Failed to fetch dashboard data:', e);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchDashboardData();
    setRefreshing(false);
  };

  const handleTakeMedication = async (item: TodayMedication) => {
    if (item.status === 'taken') return;
    if (item.current_stock <= 0) {
      Alert.alert('Out of Stock', 'Cannot log dose: Medication is out of stock.');
      return;
    }

    const now = new Date();
    const [hours, minutes] = item.scheduled_time.split(':').map(Number);
    const scheduledTime = new Date();
    scheduledTime.setHours(hours, minutes, 0, 0);

    const { error: logError } = await supabase.from('medication_logs').insert({
      medication_id: item.id,
      medication_name: item.name,
      scheduled_at: scheduledTime.toISOString(),
      taken_at: now.toISOString(),
      status: 'taken',
      dose: item.dosage,
    });

    if (logError) {
      Alert.alert('Error', 'Failed to log dose.');
      return;
    }

    // Decrement stock
    const newStock = Math.max(0, item.current_stock - 1);
    const { error: stockError } = await supabase
      .from('medications')
      .update({ current_stock: newStock })
      .eq('id', item.id);

    if (!stockError) {
      Alert.alert('Logged ✓', `${item.name} marked as taken.`);
      fetchDashboardData();
    }
  };

  const email = user?.email ?? 'User';
  const firstName = email.split('@')[0].charAt(0).toUpperCase() + email.split('@')[0].slice(1);

  const STAT_CARDS = [
    {
      title: 'Active Meds',
      value: meds.active,
      icon: 'medical' as const,
      color: Colors.brand[600],
      bg: Colors.brand[50],
    },
    {
      title: 'Taken Today',
      value: meds.takenToday,
      icon: 'checkmark-circle' as const,
      color: Colors.status.success,
      bg: '#ECFDF5',
    },
    {
      title: 'Missed Today',
      value: meds.missedToday,
      icon: 'alert-circle' as const,
      color: Colors.status.danger,
      bg: '#FEF2F2',
    },
    {
      title: 'Total Meds',
      value: meds.total,
      icon: 'albums' as const,
      color: Colors.status.info,
      bg: '#EFF6FF',
    },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        style={styles.scroll}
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
          <View>
            <Text style={styles.greeting}>{greeting} 👋</Text>
            <Text style={styles.name}>{firstName}</Text>
            {loginTime && (
              <Text style={styles.loginTime}>
                Last login: {new Date(loginTime).toLocaleString()}
              </Text>
            )}
          </View>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{firstName.charAt(0)}</Text>
          </View>
        </View>

        {/* Status Banner */}
        <View style={styles.statusBanner}>
          <View style={styles.statusDot} />
          <Text style={styles.statusText}>Live Companion Dashboard</Text>
        </View>

        {/* Missed Medication Alerter Banner */}
        {todaySchedule.filter((item) => item.status === 'missed').length > 0 && (
          <View style={styles.alertCard}>
            <View style={styles.alertHeaderRow}>
              <Ionicons name="warning" size={18} color={Colors.status.danger} />
              <Text style={styles.alertTitle}>Missed Medication Reminder</Text>
            </View>
            <Text style={styles.alertDesc}>
              You missed scheduled doses today. Tap below to log taken now:
            </Text>
            <View style={styles.alertList}>
              {todaySchedule.filter((item) => item.status === 'missed').map((item, idx) => (
                <View key={idx} style={styles.alertItemRow}>
                  <Text style={styles.alertItemText}>
                    • {item.name} {item.dosage} ({item.scheduled_time})
                  </Text>
                  <TouchableOpacity
                    style={styles.alertTakeBtn}
                    onPress={() => handleTakeMedication(item)}
                  >
                    <Text style={styles.alertTakeBtnText}>Take Now</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Stat Cards Grid */}
        <View style={styles.grid}>
          {STAT_CARDS.map((card, i) => (
            <View key={i} style={styles.statCard}>
              <View style={[styles.statIcon, { backgroundColor: card.bg }]}>
                <Ionicons name={card.icon} size={20} color={card.color} />
              </View>
              <Text style={styles.statValue}>{card.value}</Text>
              <Text style={styles.statTitle}>{card.title}</Text>
            </View>
          ))}
        </View>

        {/* Quick Actions */}
        <Text style={styles.sectionTitle}>Quick Access</Text>
        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => router.push('/medications')}
          >
            <View style={[styles.actionIcon, { backgroundColor: '#ECFDF5' }]}>
              <Ionicons name="add-circle" size={24} color={Colors.status.success} />
            </View>
            <Text style={styles.actionLabel}>Log Dose</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => router.push('/vitals')}
          >
            <View style={[styles.actionIcon, { backgroundColor: '#FEF3C7' }]}>
              <Ionicons name="fitness" size={24} color={Colors.status.warning} />
            </View>
            <Text style={styles.actionLabel}>Check Vitals</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => router.push('/settings')}
          >
            <View style={[styles.actionIcon, { backgroundColor: Colors.brand[50] }]}>
              <Ionicons name="settings" size={24} color={Colors.brand[500]} />
            </View>
            <Text style={styles.actionLabel}>Prefs</Text>
          </TouchableOpacity>
        </View>

        {/* Today's Med Checklist */}
        <Text style={styles.sectionTitle}>Today's Schedule</Text>
        <View style={styles.checklistCard}>
          {todaySchedule.length === 0 ? (
            <Text style={styles.noScheduleText}>No medications scheduled for today.</Text>
          ) : (
            todaySchedule.map((item, index) => {
              const pillColor = COLOR_MAP[item.color] || Colors.brand[500];
              const isTaken = item.status === 'taken';
              const isMissed = item.status === 'missed';

              return (
                <View key={index} style={styles.checkRow}>
                  <View style={[styles.pillColorBar, { backgroundColor: pillColor }]} />
                  <View style={styles.checkInfo}>
                    <Text style={[styles.checkName, isTaken && styles.textStrikethrough]}>
                      {item.name}
                    </Text>
                    <Text style={styles.checkTime}>
                      {item.dosage} · {item.scheduled_time}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.checkStatusBtn,
                      isTaken && styles.checkStatusTaken,
                      isMissed && styles.checkStatusMissed,
                    ]}
                    onPress={() => handleTakeMedication(item)}
                    disabled={isTaken}
                  >
                    {isTaken ? (
                      <Ionicons name="checkmark-circle" size={20} color="#fff" />
                    ) : isMissed ? (
                      <Ionicons name="alert-circle" size={20} color="#fff" />
                    ) : (
                      <Ionicons name="ellipse-outline" size={20} color={Colors.text.tertiary} />
                    )}
                  </TouchableOpacity>
                </View>
              );
            })
          )}
        </View>

        {/* Adherence Summary */}
        <View style={styles.adherenceCard}>
          <View style={styles.adherenceHeader}>
            <Ionicons name="pulse" size={20} color={Colors.brand[500]} />
            <Text style={styles.adherenceTitle}>Today's Adherence Rate</Text>
          </View>
          <View style={styles.progressBarBg}>
            <View
              style={[
                styles.progressBarFill,
                {
                  width: `${
                    meds.takenToday + meds.missedToday > 0
                      ? Math.round(
                          (meds.takenToday / (meds.takenToday + meds.missedToday)) * 100
                        )
                      : 0
                  }%`,
                },
              ]}
            />
          </View>
          <Text style={styles.adherencePercent}>
            {meds.takenToday + meds.missedToday > 0
              ? `${Math.round(
                  (meds.takenToday / (meds.takenToday + meds.missedToday)) * 100
                )}% of scheduled doses taken`
              : 'No scheduled doses logged today'}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scroll: { flex: 1 },
  scrollContent: { padding: 20, paddingBottom: 40 },
  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  greeting: {
    fontSize: 14,
    color: Colors.text.secondary,
    fontWeight: '600',
  },
  name: {
    fontSize: 26,
    fontWeight: '900',
    color: Colors.text.primary,
    letterSpacing: -0.5,
    marginTop: 2,
  },
  loginTime: {
    fontSize: 11,
    color: Colors.text.tertiary,
    fontWeight: '600',
    marginTop: 4,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: Colors.brand[500],
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: Colors.brand[500],
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  avatarText: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '800',
  },
  // Status
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.status.success,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#065F46',
  },
  // Grid
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 28,
  },
  statCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  statIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  statValue: {
    fontSize: 26,
    fontWeight: '900',
    color: Colors.text.primary,
    letterSpacing: -1,
  },
  statTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text.tertiary,
    marginTop: 4,
  },
  // Actions
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.text.primary,
    marginBottom: 14,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 28,
  },
  actionCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: 18,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
  },
  actionIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  actionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.text.secondary,
  },
  // Checklist Card
  checklistCard: {
    backgroundColor: Colors.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    padding: 16,
    marginBottom: 28,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.background,
  },
  pillColorBar: {
    width: 6,
    height: 32,
    borderRadius: 3,
    marginRight: 12,
  },
  checkInfo: {
    flex: 1,
  },
  checkName: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.text.primary,
  },
  textStrikethrough: {
    textDecorationLine: 'line-through',
    color: Colors.text.tertiary,
  },
  checkTime: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text.tertiary,
    marginTop: 2,
  },
  checkStatusBtn: {
    padding: 6,
  },
  checkStatusTaken: {
    backgroundColor: Colors.status.success,
    borderRadius: 12,
    padding: 4,
  },
  checkStatusMissed: {
    backgroundColor: Colors.status.danger,
    borderRadius: 12,
    padding: 4,
  },
  noScheduleText: {
    fontSize: 13,
    color: Colors.text.tertiary,
    fontWeight: '500',
    textAlign: 'center',
    paddingVertical: 16,
    fontStyle: 'italic',
  },
  // Adherence
  adherenceCard: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
  },
  adherenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  adherenceTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text.primary,
  },
  progressBarBg: {
    height: 10,
    borderRadius: 5,
    backgroundColor: '#E2E8F0',
    marginBottom: 8,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 5,
    backgroundColor: Colors.brand[500],
  },
  adherencePercent: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text.secondary,
  },
  // Missed alert card
  alertCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 22,
    padding: 16,
    marginBottom: 24,
  },
  alertHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  alertTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#991B1B',
  },
  alertDesc: {
    fontSize: 11,
    fontWeight: '600',
    color: '#7F1D1D',
    marginTop: 6,
  },
  alertList: {
    marginTop: 10,
    gap: 8,
  },
  alertItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  alertItemText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#991B1B',
    flex: 1,
    marginRight: 8,
  },
  alertTakeBtn: {
    backgroundColor: Colors.status.danger,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  alertTakeBtnText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
});
