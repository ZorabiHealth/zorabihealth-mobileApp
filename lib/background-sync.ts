import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const BACKGROUND_SYNC_TASK = 'zorabihealth-background-sync';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

interface AlarmEntry {
  medication_id: string;
  medication_name: string;
  dosage: string;
  current_stock: number;
  scheduled_time: string;
  scheduled_date: string;
  status: 'pending' | 'scheduled' | 'taken' | 'snoozed' | 'missed';
  local_notification_id: string | null;
  log_id: string | null;
  snoozed_until: string | null;
}

interface OfflineAction {
  id: string;
  table: 'medication_logs' | 'medications';
  action: 'insert' | 'update';
  payload: Record<string, unknown>;
  created_at: string;
}

// ─── Task Definition (global scope) ────────────────────────────

TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  try {
    const sessionToken = await readSessionFromStorage();
    if (!sessionToken) {
      return BackgroundTask.BackgroundTaskResult.Success;
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: { Authorization: `Bearer ${sessionToken}` },
      },
    });

    const userId = await getUserId(supabase);

    await syncOfflineQueue(supabase);
    await checkAndRescheduleAlarms(supabase);
    if (userId) {
      await pollPendingNotifications(supabase, userId);
    }

    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (error) {
    console.error('[BackgroundSync] Task failed:', error);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

// ─── Session helpers ───────────────────────────────────────────

async function readSessionFromStorage(): Promise<string | null> {
  try {
    const storageKey = `sb-${extractProjectRef(supabaseUrl)}-auth-token`;
    const raw = await SecureStore.getItemAsync(storageKey);
    if (!raw) return null;
    const session = JSON.parse(raw);
    return session.access_token || null;
  } catch {
    return null;
  }
}

function extractProjectRef(url: string): string {
  const match = url.match(/https:\/\/([^.]+)\./);
  return match ? match[1] : '';
}

async function getUserId(
  supabase: any
): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getUser();
    return data.user?.id || null;
  } catch {
    return null;
  }
}

// ─── File helpers ──────────────────────────────────────────────

async function readFile<T>(name: string, fallback: T): Promise<T> {
  try {
    const { File, Paths } = await import('expo-file-system');
    const file = new File(Paths.document, name);
    if (!(file as any).exists) return fallback;
    const raw = await file.text();
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function writeFile(name: string, data: unknown): Promise<void> {
  try {
    const { File, Paths } = await import('expo-file-system');
    const file = new File(Paths.document, name);
    (file as any).write(JSON.stringify(data));
  } catch (e) {
    console.warn('[BackgroundSync] Failed to write', name, e);
  }
}

// ─── Task 1: Sync offline queue ────────────────────────────────

async function syncOfflineQueue(
  supabase: any
): Promise<void> {
  const queue = await readFile<OfflineAction[]>('zh_offline_queue.json', []);
  if (queue.length === 0) return;

  const remaining: OfflineAction[] = [];

  for (const item of queue) {
    try {
      if (item.action === 'update') {
        const { error } = await supabase
          .from(item.table)
          .update(item.payload)
          .eq('id', item.payload.id);
        if (error) throw error;
      } else if (item.action === 'insert') {
        const { error } = await supabase
          .from(item.table)
          .insert(item.payload);
        if (error) throw error;
      }
    } catch (e) {
      console.warn(`[BackgroundSync] Offline sync failed for ${item.id}:`, e);
      remaining.push(item);
    }
  }

  await writeFile('zh_offline_queue.json', remaining);
}

// ─── Task 2: Check and reschedule alarms ───────────────────────

async function checkAndRescheduleAlarms(
  supabase: any
): Promise<void> {
  const schedule = await readFile<AlarmEntry[]>('zh_alarm_schedule.json', []);
  if (schedule.length === 0) return;

  const now = Date.now();
  let changed = false;

  for (const entry of schedule) {
    if (entry.status === 'taken') continue;

    const [hours, minutes] = entry.scheduled_time.split(':').map(Number);
    const scheduledDate = new Date(entry.scheduled_date);
    scheduledDate.setHours(hours, minutes, 0, 0);
    const scheduledMs = scheduledDate.getTime();

    if (scheduledMs <= now && entry.status === 'scheduled') {
      entry.status = 'pending';
      changed = true;
    }

    if (entry.snoozed_until && new Date(entry.snoozed_until).getTime() <= now) {
      if (entry.status === 'snoozed') {
        entry.status = 'pending';
        changed = true;
      }
    }
  }

  if (changed) {
    await writeFile('zh_alarm_schedule.json', schedule);
  }
}

// ─── Task 3: Poll pending server notifications ─────────────────

async function pollPendingNotifications(
  supabase: any,
  userId: string
): Promise<void> {
  const { lastChecked, shownIds } = await readCheckpoint();

  const { data: raw } = await supabase
    .from('notifications')
    .select('id, title, body, category, priority, data, created_at')
    .eq('user_id', userId)
    .is('read_at', null)
    .gte('created_at', lastChecked)
    .order('created_at', { ascending: false })
    .limit(10);

  if (!raw || raw.length === 0) {
    await saveCheckpoint(new Date().toISOString(), shownIds);
    return;
  }

  const notifications: Array<{
    id: string; title: string; body: string;
    category: string; priority: string;
    data: Record<string, unknown>; created_at: string;
  }> = raw;

  const newIds = new Set(shownIds);
  for (const notif of notifications) {
    if (newIds.has(notif.id)) continue;
    newIds.add(notif.id);

    await showBackgroundNotification({
      title: notif.title,
      body: notif.body || '',
      category: notif.category || 'system',
      priority: notif.priority || 'normal',
      data: (notif.data || {}) as Record<string, unknown>,
    });
  }

  await saveCheckpoint(new Date().toISOString(), Array.from(newIds));
}

interface BackgroundNotification {
  title: string;
  body: string;
  category: string;
  priority: string;
  data: Record<string, unknown>;
}

async function showBackgroundNotification(n: BackgroundNotification): Promise<void> {
  try {
    const Notifications = await import('expo-notifications');

    if (Platform.OS === 'android') {
      const channelId = `zorabihealth_${n.category}`;
      await Notifications.setNotificationChannelAsync(channelId, {
        name: n.category.charAt(0).toUpperCase() + n.category.slice(1),
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#2F6BFF',
      });
    }

    await Notifications.scheduleNotificationAsync({
      content: {
        title: n.title,
        body: n.body,
        data: n.data,
        sound: true,
        ...(Platform.OS === 'android' && {
          channelId: `zorabihealth_${n.category}`,
          priority: n.priority === 'critical' || n.priority === 'high'
            ? Notifications.AndroidNotificationPriority.HIGH
            : Notifications.AndroidNotificationPriority.DEFAULT,
        }),
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1 },
    });
  } catch (e) {
    console.warn('[BackgroundSync] Failed to show notification:', e);
  }
}

async function readCheckpoint(): Promise<{
  lastChecked: string;
  shownIds: string[];
}> {
  const data = await readFile<{ lastChecked: string; shownIds: string[] }>(
    'zh_notification_checkpoint.json',
    { lastChecked: new Date(0).toISOString(), shownIds: [] }
  );
  return data;
}

async function saveCheckpoint(
  lastChecked: string,
  shownIds: string[]
): Promise<void> {
  // Keep only the last 100 IDs to prevent unbounded growth
  const trimmed = shownIds.slice(-100);
  await writeFile('zh_notification_checkpoint.json', {
    lastChecked,
    shownIds: trimmed,
  });
}

// ─── Registration ──────────────────────────────────────────────

export async function registerBackgroundSync(
  minimumIntervalMinutes = 60
): Promise<void> {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) {
      console.log('[BackgroundSync] Not available on this device');
      return;
    }

    const isRegistered = await TaskManager.isTaskRegisteredAsync(
      BACKGROUND_SYNC_TASK
    );
    if (isRegistered) {
      await BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
    }

    await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, {
      minimumInterval: minimumIntervalMinutes,
    });
  } catch (e) {
    console.warn('[BackgroundSync] Registration failed:', e);
  }
}

export async function unregisterBackgroundSync(): Promise<void> {
  try {
    await BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
  } catch (e) {
    console.warn('[BackgroundSync] Unregister failed:', e);
  }
}

export async function triggerBackgroundSyncForTesting(): Promise<void> {
  try {
    await BackgroundTask.triggerTaskWorkerForTestingAsync();
  } catch (e) {
    console.warn('[BackgroundSync] Trigger failed:', e);
  }
}
