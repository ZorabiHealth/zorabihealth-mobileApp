import React, { useEffect, useState } from 'react';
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
  Modal,
  AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../lib/auth-context';
import { supabase } from '../../lib/supabase';
import { Colors } from '../../constants/Colors';
import {
  buildScheduleFromRemote,
  loadMedicationCache,
  saveAlarmSchedule,
  saveMedicationCache,
  rescheduleAll,
  queueOfflineAction,
  syncOfflineQueue,
} from '../../lib/alarm-queue';

interface Medication {
  id: string;
  name: string;
  generic_name?: string | null;
  dosage: string;
  frequency: string;
  scheduled_times: string[];
  is_active: boolean;
  color: string;
  category: string;
  current_stock: number;
  refill_at: number;
  prescribed_by?: string | null;
  notes?: string | null;
  start_date?: string;
  phone_for_alerts?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  alert_after_misses?: number;
}

interface MedicationLog {
  id: string;
  medication_id: string;
  status: string;
  scheduled_at: string;
  snoozed_until: string | null;
}

const FREQUENCIES = [
  { value: 'daily', label: 'Once Daily' },
  { value: 'twice_daily', label: 'Twice Daily' },
  { value: 'three_times_daily', label: 'Three Times Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'as_needed', label: 'As Needed' },
];

const COLORS = ['blue', 'red', 'green', 'yellow', 'purple', 'pink', 'orange'];

const COLOR_MAP: Record<string, string> = {
  blue: Colors.brand[500],
  red: Colors.status.danger,
  green: Colors.status.success,
  yellow: Colors.status.warning,
  purple: '#8B5CF6',
  pink: '#EC4899',
  orange: '#F97316',
};

const CATEGORIES = ['Heart', 'Diabetes', 'Vitamins', 'Pain', 'Respiratory', 'Other'];

export default function MedicationsScreen() {
  const { user } = useAuth();
  const [medications, setMedications] = useState<Medication[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  // Modal State for Add/Edit
  const [modalVisible, setModalVisible] = useState(false);
  const [editingMed, setEditingMed] = useState<Medication | null>(null);

  // Form Fields State
  const [name, setName] = useState('');
  const [genericName, setGenericName] = useState('');
  const [dosage, setDosage] = useState('');
  const [frequency, setFrequency] = useState('daily');
  const [scheduledTimes, setScheduledTimes] = useState('08:00');
  const [color, setColor] = useState('blue');
  const [category, setCategory] = useState('Other');
  const [currentStock, setCurrentStock] = useState('30');
  const [refillAt, setRefillAt] = useState('7');
  const [prescribedBy, setPrescribedBy] = useState('');
  const [notes, setNotes] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [phoneForAlerts, setPhoneForAlerts] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [alertAfterMisses, setAlertAfterMisses] = useState('2');

  const fetchMedications = async () => {
    if (!user?.id) return;

    try {
      await syncOfflineQueue();

      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);

      const { data, error } = await supabase
        .from('medications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const remoteMeds = (data || []) as Medication[];
      setMedications(remoteMeds);
      await saveMedicationCache(remoteMeds);

      const { data: logs } = await supabase
        .from('medication_logs')
        .select('id, medication_id, status, scheduled_at, snoozed_until')
        .gte('scheduled_at', startOfDay.toISOString());

      const activeMeds = remoteMeds
        .filter((med) => med.is_active)
        .map((med) => ({
          id: med.id,
          name: med.name,
          dosage: med.dosage,
          current_stock: med.current_stock,
          scheduled_times: med.scheduled_times || [],
        }));
      const schedule = buildScheduleFromRemote(activeMeds, (logs || []) as MedicationLog[]);
      const scheduled = await rescheduleAll(schedule);
      await saveAlarmSchedule(scheduled);
    } catch (error) {
      console.warn('[Medications] Remote sync failed, using local cache:', error);
      const cached = await loadMedicationCache<Medication>();
      setMedications(cached);
    }
  };

  useEffect(() => {
    fetchMedications();
  }, [user]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        fetchMedications();
      }
    });
    return () => subscription.remove();
  }, [user?.id]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchMedications();
    setRefreshing(false);
  };

  const openAddModal = () => {
    setEditingMed(null);
    setName('');
    setGenericName('');
    setDosage('');
    setFrequency('daily');
    setScheduledTimes('08:00');
    setColor('blue');
    setCategory('Other');
    setCurrentStock('30');
    setRefillAt('7');
    setPrescribedBy('');
    setNotes('');
    setIsActive(true);
    setPhoneForAlerts('');
    setEmergencyName('');
    setEmergencyPhone('');
    setAlertAfterMisses('2');
    setModalVisible(true);
  };

  const openEditModal = (med: Medication) => {
    setEditingMed(med);
    setName(med.name);
    setGenericName(med.generic_name || '');
    setDosage(med.dosage);
    setFrequency(med.frequency);
    setScheduledTimes(med.scheduled_times?.join(', ') || '08:00');
    setColor(med.color || 'blue');
    setCategory(med.category || 'Other');
    setCurrentStock(String(med.current_stock));
    setRefillAt(String(med.refill_at));
    setPrescribedBy(med.prescribed_by || '');
    setNotes(med.notes || '');
    setIsActive(med.is_active);
    setPhoneForAlerts(med.phone_for_alerts || '');
    setEmergencyName(med.emergency_contact_name || '');
    setEmergencyPhone(med.emergency_contact_phone || '');
    setAlertAfterMisses(String(med.alert_after_misses || 2));
    setModalVisible(true);
  };

  const handleSaveMedication = async () => {
    if (!name.trim() || !dosage.trim()) {
      Alert.alert('Required Fields', 'Please fill in the Medication Name and Dosage.');
      return;
    }

    const timesArray = scheduledTimes
      .split(',')
      .map((t) => t.trim())
      .filter((t) => /^([0-9]|0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$/.test(t));

    if (timesArray.length === 0 && frequency !== 'as_needed') {
      Alert.alert(
        'Invalid Times',
        'Please enter at least one valid time in HH:MM format (e.g. 08:00, 20:00).'
      );
      return;
    }

    const payload = {
      user_id: user?.id,
      name: name.trim(),
      generic_name: genericName.trim() || null,
      dosage: dosage.trim(),
      frequency,
      scheduled_times: timesArray,
      is_active: isActive,
      color,
      category,
      current_stock: isNaN(parseInt(currentStock)) ? 30 : parseInt(currentStock),
      refill_at: isNaN(parseInt(refillAt)) ? 7 : parseInt(refillAt),
      prescribed_by: prescribedBy.trim() || null,
      notes: notes.trim() || null,
      start_date: editingMed?.start_date || new Date().toISOString().slice(0, 10),
      phone_for_alerts: phoneForAlerts.trim() || null,
      emergency_contact_name: emergencyName.trim() || null,
      emergency_contact_phone: emergencyPhone.trim() || null,
      alert_after_misses: isNaN(parseInt(alertAfterMisses)) ? 2 : parseInt(alertAfterMisses),
    };

    const optimisticMedication = {
      ...payload,
      id: editingMed?.id || `local-${Date.now()}`,
    } as Medication;
    const nextMeds = editingMed
      ? medications.map((med) => (med.id === editingMed.id ? { ...med, ...optimisticMedication } : med))
      : [optimisticMedication, ...medications];
    setMedications(nextMeds);
    await saveMedicationCache(nextMeds);
    setModalVisible(false);

    try {
      if (editingMed) {
        const { error } = await supabase
          .from('medications')
          .update(payload)
          .eq('id', editingMed.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('medications').insert(payload);
        if (error) throw error;
      }
      fetchMedications();
    } catch (error) {
      console.warn('[Medications] Save failed, queued for retry:', error);
      await queueOfflineAction({
        table: 'medications',
        action: editingMed ? 'update' : 'insert',
        payload: editingMed ? { id: editingMed.id, ...payload } : payload,
      });
    }
  };

  const handleDeleteMedication = async (medId: string) => {
    Alert.alert('Delete Medication', 'Are you sure you want to delete this medication?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('medications').delete().eq('id', medId);
          if (error) {
            Alert.alert('Error', 'Failed to delete medication.');
          } else {
            setModalVisible(false);
            fetchMedications();
          }
        },
      },
    ]);
  };

  const handleLogDose = async (med: Medication) => {
    if (med.current_stock <= 0) {
      Alert.alert('Out of Stock', 'Cannot log dose: Medication is out of stock.');
      return;
    }

    const now = new Date();
    const logPayload = {
      medication_id: med.id,
      medication_name: med.name,
      scheduled_at: now.toISOString(),
      taken_at: now.toISOString(),
      status: 'taken',
      dose: med.dosage,
    };

    const newStock = Math.max(0, med.current_stock - 1);
    const updatedMeds = medications.map((m) =>
      m.id === med.id ? { ...m, current_stock: newStock } : m
    );
    setMedications(updatedMeds);
    await saveMedicationCache(updatedMeds);

    try {
      const { error: logError } = await supabase.from('medication_logs').insert(logPayload);
      if (logError) throw logError;

      const { error: stockError } = await supabase
        .from('medications')
        .update({ current_stock: newStock })
        .eq('id', med.id);
      if (stockError) throw stockError;
    } catch (error) {
      console.warn('[Medications] Dose log failed, queued for retry:', error);
      await queueOfflineAction({ table: 'medication_logs', action: 'insert', payload: logPayload });
      await queueOfflineAction({
        table: 'medications',
        action: 'update',
        payload: { id: med.id, current_stock: newStock },
      });
    }

    Alert.alert('Dose Logged', `${med.name} marked as taken. Remaining stock: ${newStock}`);
  };

  const activeMeds = medications.filter((m) => m.is_active);
  const inactiveMeds = medications.filter((m) => !m.is_active);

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
          <View>
            <Text style={styles.title}>Medications</Text>
            <Text style={styles.subtitle}>Manage your prescriptions and log doses</Text>
          </View>
          <TouchableOpacity style={styles.addButton} onPress={openAddModal}>
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={styles.addButtonText}>Add</Text>
          </TouchableOpacity>
        </View>

        {/* List of Active Meds */}
        {activeMeds.length === 0 && (
          <View style={styles.emptyState}>
            <View style={styles.emptyIcon}>
              <Ionicons name="medical-outline" size={40} color={Colors.text.tertiary} />
            </View>
            <Text style={styles.emptyTitle}>No Active Meds</Text>
            <Text style={styles.emptyBody}>
              Tap "Add" at the top to record your first medication.
            </Text>
          </View>
        )}

        {activeMeds.map((med) => {
          const pillColor = COLOR_MAP[med.color] ?? Colors.brand[500];
          const lowStock = med.current_stock <= med.refill_at;

          return (
            <TouchableOpacity
              key={med.id}
              style={styles.medCard}
              onPress={() => openEditModal(med)}
              activeOpacity={0.8}
            >
              <View style={styles.medRow}>
                {/* Color Pill */}
                <View style={[styles.medDot, { backgroundColor: pillColor }]} />
                <View style={styles.medInfo}>
                  <View style={styles.medTitleRow}>
                    <Text style={styles.medName}>{med.name}</Text>
                    {med.generic_name && (
                      <Text style={styles.genericName}>({med.generic_name})</Text>
                    )}
                  </View>
                  <Text style={styles.medDosage}>
                    {med.dosage} ·{' '}
                    {FREQUENCIES.find((f) => f.value === med.frequency)?.label ?? med.frequency}
                  </Text>
                  <View style={styles.medMeta}>
                    <View style={styles.metaChip}>
                      <Ionicons name="time-outline" size={12} color={Colors.text.tertiary} />
                      <Text style={styles.metaText}>
                        {med.scheduled_times?.join(', ') || 'As needed'}
                      </Text>
                    </View>
                    <View style={styles.metaChip}>
                      <Ionicons name="cube-outline" size={12} color={Colors.text.tertiary} />
                      <Text style={styles.metaText}>{med.current_stock} left</Text>
                    </View>
                  </View>
                </View>

                {/* Quick Log Button */}
                <TouchableOpacity
                  style={styles.logBtn}
                  onPress={() => handleLogDose(med)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="checkmark" size={18} color="#fff" />
                </TouchableOpacity>
              </View>

              {/* Low stock warning */}
              {lowStock && (
                <View
                  style={[
                    styles.lowStockBanner,
                    { backgroundColor: med.current_stock === 0 ? '#FEE2E2' : '#FEF3C7' },
                  ]}
                >
                  <Ionicons
                    name="warning-outline"
                    size={14}
                    color={med.current_stock === 0 ? Colors.status.danger : Colors.status.warning}
                  />
                  <Text
                    style={[
                      styles.lowStockText,
                      { color: med.current_stock === 0 ? '#991B1B' : '#92400E' },
                    ]}
                  >
                    {med.current_stock === 0
                      ? 'Out of stock! Refill required.'
                      : `Low stock: ${med.current_stock} left (threshold: ${med.refill_at})`}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}

        {/* Inactive Section */}
        {inactiveMeds.length > 0 && (
          <>
            <Text style={styles.sectionLabel}>Inactive Medications</Text>
            {inactiveMeds.map((med) => (
              <TouchableOpacity
                key={med.id}
                style={[styles.medCard, styles.medCardInactive]}
                onPress={() => openEditModal(med)}
                activeOpacity={0.8}
              >
                <View style={styles.medRow}>
                  <View style={[styles.medDot, { backgroundColor: Colors.text.tertiary }]} />
                  <View style={styles.medInfo}>
                    <Text style={[styles.medName, { color: Colors.text.tertiary }]}>
                      {med.name}
                    </Text>
                    <Text style={styles.medDosage}>{med.dosage}</Text>
                  </View>
                  <Ionicons name="eye-off-outline" size={16} color={Colors.text.tertiary} />
                </View>
              </TouchableOpacity>
            ))}
          </>
        )}
      </ScrollView>

      {/* CRUD Modal Form */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingMed ? 'Edit Medication' : 'Add Medication'}
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)} style={styles.closeBtn}>
                <Ionicons name="close" size={24} color={Colors.text.primary} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.formContainer}>
              {/* Name */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Medication Name *</Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="e.g. Lipitor"
                  placeholderTextColor={Colors.text.tertiary}
                  value={name}
                  onChangeText={setName}
                />
              </View>

              {/* Generic Name */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Generic Name</Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="e.g. Atorvastatin"
                  placeholderTextColor={Colors.text.tertiary}
                  value={genericName}
                  onChangeText={setGenericName}
                />
              </View>

              {/* Dosage & Frequency */}
              <View style={styles.rowForm}>
                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.formLabel}>Dosage *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="e.g. 10mg"
                    placeholderTextColor={Colors.text.tertiary}
                    value={dosage}
                    onChangeText={setDosage}
                  />
                </View>
                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.formLabel}>Frequency</Text>
                  <View style={styles.selectWrapper}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      {FREQUENCIES.map((f) => (
                        <TouchableOpacity
                          key={f.value}
                          style={[
                            styles.chip,
                            frequency === f.value && styles.activeChip,
                          ]}
                          onPress={() => setFrequency(f.value)}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              frequency === f.value && styles.activeChipText,
                            ]}
                          >
                            {f.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                </View>
              </View>

              {/* Scheduled Times */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Scheduled Times (comma-separated HH:MM)</Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="08:00, 20:00"
                  placeholderTextColor={Colors.text.tertiary}
                  value={scheduledTimes}
                  onChangeText={setScheduledTimes}
                />
              </View>

              {/* Stock Inputs */}
              <View style={styles.rowForm}>
                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.formLabel}>Current Stock</Text>
                  <TextInput
                    style={styles.formInput}
                    keyboardType="number-pad"
                    placeholder="30"
                    placeholderTextColor={Colors.text.tertiary}
                    value={currentStock}
                    onChangeText={setCurrentStock}
                  />
                </View>
                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.formLabel}>Refill Warning At</Text>
                  <TextInput
                    style={styles.formInput}
                    keyboardType="number-pad"
                    placeholder="7"
                    placeholderTextColor={Colors.text.tertiary}
                    value={refillAt}
                    onChangeText={setRefillAt}
                  />
                </View>
              </View>

              {/* Prescribed By & Notes */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Prescribing Doctor</Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="e.g. Dr. Jenkins"
                  placeholderTextColor={Colors.text.tertiary}
                  value={prescribedBy}
                  onChangeText={setPrescribedBy}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Category</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {CATEGORIES.map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      style={[
                        styles.chip,
                        category === cat && styles.activeChip,
                      ]}
                      onPress={() => setCategory(cat)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          category === cat && styles.activeChipText,
                        ]}
                      >
                        {cat}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              {/* Color Select */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Pill Color Theme</Text>
                <View style={styles.colorRow}>
                  {COLORS.map((c) => (
                    <TouchableOpacity
                      key={c}
                      style={[
                        styles.colorDot,
                        { backgroundColor: COLOR_MAP[c] },
                        color === c && styles.activeColorDot,
                      ]}
                      onPress={() => setColor(c)}
                    />
                  ))}
                </View>
              </View>

              {/* Active Toggle */}
              <View style={styles.toggleRow}>
                <View>
                  <Text style={styles.toggleLabel}>Active Prescription</Text>
                  <Text style={styles.toggleSub}>Show in home notifications and log lists</Text>
                </View>
                <Switch
                  value={isActive}
                  onValueChange={setIsActive}
                  trackColor={{ false: '#D4D4D8', true: Colors.brand[200] }}
                  thumbColor={isActive ? Colors.brand[500] : '#F4F4F5'}
                />
              </View>

              {/* Alarms & Alerts */}
              <View style={styles.formGroup}>
                <Text style={styles.sectionDivider}>Device Alarms & Escalations</Text>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Alert Phone Number</Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="e.g. +91XXXXXXXXXX"
                  placeholderTextColor={Colors.text.tertiary}
                  value={phoneForAlerts}
                  onChangeText={setPhoneForAlerts}
                />
              </View>

              <View style={styles.rowForm}>
                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.formLabel}>Emergency Name</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Contact Name"
                    placeholderTextColor={Colors.text.tertiary}
                    value={emergencyName}
                    onChangeText={setEmergencyName}
                  />
                </View>
                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.formLabel}>Emergency Phone</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Contact Phone"
                    placeholderTextColor={Colors.text.tertiary}
                    value={emergencyPhone}
                    onChangeText={setEmergencyPhone}
                  />
                </View>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Alert after missed doses</Text>
                <TextInput
                  style={styles.formInput}
                  keyboardType="number-pad"
                  placeholder="2"
                  placeholderTextColor={Colors.text.tertiary}
                  value={alertAfterMisses}
                  onChangeText={setAlertAfterMisses}
                />
              </View>

              {/* Notes */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Notes</Text>
                <TextInput
                  style={[styles.formInput, styles.textArea]}
                  multiline
                  placeholder="Additional instructions e.g. Take with food"
                  placeholderTextColor={Colors.text.tertiary}
                  value={notes}
                  onChangeText={setNotes}
                />
              </View>

              {/* Actions */}
              <TouchableOpacity style={styles.saveBtn} onPress={handleSaveMedication}>
                <Text style={styles.saveBtnText}>Save Medication</Text>
              </TouchableOpacity>

              {editingMed && (
                <TouchableOpacity
                  style={styles.deleteBtn}
                  onPress={() => handleDeleteMedication(editingMed.id)}
                >
                  <Ionicons name="trash-outline" size={16} color={Colors.status.danger} />
                  <Text style={styles.deleteBtnText}>Delete Medication</Text>
                </TouchableOpacity>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scrollContent: { padding: 20, paddingBottom: 40 },
  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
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
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.brand[500],
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    shadowColor: Colors.brand[500],
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  addButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  // Empty state
  emptyState: {
    alignItems: 'center',
    paddingVertical: 64,
  },
  emptyIcon: {
    width: 80,
    height: 80,
    borderRadius: 24,
    backgroundColor: Colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.text.secondary,
    marginBottom: 6,
  },
  emptyBody: {
    fontSize: 13,
    color: Colors.text.tertiary,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 240,
  },
  // Card
  medCard: {
    backgroundColor: Colors.surface,
    borderRadius: 22,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  medCardInactive: {
    opacity: 0.6,
  },
  medRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  medDot: {
    width: 8,
    height: 48,
    borderRadius: 4,
  },
  medInfo: {
    flex: 1,
  },
  medTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: 6,
  },
  medName: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.text.primary,
  },
  genericName: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text.tertiary,
  },
  medDosage: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text.secondary,
    marginTop: 3,
  },
  medMeta: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.background,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  metaText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.text.tertiary,
  },
  logBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: Colors.status.success,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: Colors.status.success,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  lowStockBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    borderRadius: 12,
    padding: 10,
  },
  lowStockText: {
    fontSize: 11,
    fontWeight: '700',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.text.tertiary,
    marginTop: 24,
    marginBottom: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  // Modal Overlays
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    height: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surfaceBorder,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: Colors.text.primary,
    letterSpacing: -0.5,
  },
  closeBtn: {
    padding: 4,
  },
  // Form Containers
  formContainer: {
    padding: 20,
    paddingBottom: 64,
  },
  formGroup: {
    marginBottom: 18,
  },
  rowForm: {
    flexDirection: 'row',
    gap: 14,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.text.secondary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  formInput: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
    borderRadius: 14,
    paddingHorizontal: 16,
    height: 48,
    fontSize: 14,
    color: Colors.text.primary,
    fontWeight: '600',
  },
  textArea: {
    height: 90,
    paddingTop: 12,
    textAlignVertical: 'top',
  },
  selectWrapper: {
    height: 48,
    justifyContent: 'center',
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.background,
    marginRight: 8,
    borderWidth: 1,
    borderColor: Colors.surfaceBorder,
  },
  activeChip: {
    backgroundColor: Colors.brand[500],
    borderColor: Colors.brand[500],
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.text.secondary,
  },
  activeChipText: {
    color: '#fff',
  },
  // Colors Row
  colorRow: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 6,
  },
  colorDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  activeColorDot: {
    borderColor: Colors.text.primary,
    transform: [{ scale: 1.1 }],
  },
  // Toggles
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderRadius: 16,
    padding: 16,
    marginBottom: 18,
  },
  toggleLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text.primary,
  },
  toggleSub: {
    fontSize: 11,
    fontWeight: '500',
    color: Colors.text.tertiary,
    marginTop: 2,
  },
  // Buttons
  saveBtn: {
    backgroundColor: Colors.brand[500],
    height: 52,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
    shadowColor: Colors.brand[500],
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  saveBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    marginTop: 12,
  },
  deleteBtnText: {
    color: Colors.status.danger,
    fontSize: 14,
    fontWeight: '700',
  },
  sectionDivider: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.brand[600],
    marginTop: 18,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
});
