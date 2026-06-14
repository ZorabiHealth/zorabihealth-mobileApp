import { Platform } from "react-native";
import { Paths, File } from "expo-file-system";
import Constants, { ExecutionEnvironment } from "expo-constants";

export interface AlarmEntry {
  medication_id: string;
  medication_name: string;
  dosage: string;
  current_stock: number;
  scheduled_time: string;
  scheduled_date: string;
  status: "pending" | "scheduled" | "taken" | "snoozed" | "missed";
  local_notification_id: string | null;
  log_id: string | null;
  snoozed_until: string | null;
}

interface OfflineAction {
  id: string;
  table: "medication_logs" | "medications";
  action: "insert" | "update";
  payload: Record<string, unknown>;
  created_at: string;
}

const FILE_SCHEDULE = "zh_alarm_schedule.json";
const FILE_QUEUE = "zh_offline_queue.json";
const FILE_MEDICATION_CACHE = "zh_medications_cache.json";

async function readJSON<T>(filename: string, fallback: T): Promise<T> {
  try {
    const file = new File(Paths.document, filename);
    if (!(file as any).exists) return fallback;
    const raw = await file.text();
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function writeJSON(filename: string, data: unknown): Promise<void> {
  try {
    const file = new File(Paths.document, filename);
    (file as any).write(JSON.stringify(data));
  } catch (e) {
    console.warn(`[AlarmQueue] Failed to write ${filename}:`, e);
  }
}

// ─── Schedule Persistence ─────────────────────────────────────

export async function loadAlarmSchedule(): Promise<AlarmEntry[]> {
  return readJSON<AlarmEntry[]>(FILE_SCHEDULE, []);
}

export async function saveAlarmSchedule(entries: AlarmEntry[]) {
  await writeJSON(FILE_SCHEDULE, entries);
}

export async function loadMedicationCache<T>(): Promise<T[]> {
  return readJSON<T[]>(FILE_MEDICATION_CACHE, []);
}

export async function saveMedicationCache<T>(medications: T[]): Promise<void> {
  await writeJSON(FILE_MEDICATION_CACHE, medications);
}

// ─── Local Notification Scheduling ────────────────────────────

export async function scheduleLocalAlarm(
  entry: AlarmEntry
): Promise<string | null> {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return null;
  }
  try {
    const Notifications = await import("expo-notifications");
    const permissions = await Notifications.getPermissionsAsync();
    const finalPermission =
      permissions.status === "granted"
        ? permissions
        : await Notifications.requestPermissionsAsync();

    if (finalPermission.status !== "granted") {
      return null;
    }

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("zorabihealth_medication", {
        name: "Medication",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#2F6BFF",
      });
    }

    if (entry.local_notification_id) {
      await Notifications.cancelScheduledNotificationAsync(
        entry.local_notification_id
      );
    }

    const [hours, minutes] = entry.scheduled_time.split(":").map(Number);
    const triggerDate = new Date(entry.scheduled_date);
    triggerDate.setHours(hours, minutes, 0, 0);

    if (triggerDate.getTime() <= Date.now()) return null;

    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: "Medication Reminder",
        body: `Time to take ${entry.medication_name} (${entry.dosage})`,
        data: {
          category: "medication",
          medication_id: entry.medication_id,
          scheduled_time: entry.scheduled_time,
        },
        sound: true,
        priority: Notifications.AndroidNotificationPriority.HIGH,
        ...(Platform.OS === "android" && {
          channelId: "zorabihealth_medication",
        }),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
      },
    });

    return id;
  } catch (e) {
    console.warn("[AlarmQueue] Failed to schedule local alarm:", e);
    return null;
  }
}

export async function cancelLocalAlarm(notificationId: string | null) {
  if (!notificationId) return;
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
  try {
    const Notifications = await import("expo-notifications");
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  } catch (e) {
    console.warn("[AlarmQueue] Failed to cancel alarm:", e);
  }
}

export async function rescheduleAll(entries: AlarmEntry[]): Promise<AlarmEntry[]> {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return entries;
  }
  const updated: AlarmEntry[] = [];
  for (const entry of entries) {
    if (entry.status === "taken" || entry.status === "missed") continue;
    const notifId = await scheduleLocalAlarm(entry);
    updated.push({ ...entry, local_notification_id: notifId });
  }
  return updated;
}

// ─── Build schedule from remote data ──────────────────────────

export function buildScheduleFromRemote(
  medications: { id: string; name: string; dosage: string; current_stock: number; scheduled_times: string[] }[],
  existingLogs: { medication_id: string; status: string; scheduled_at: string; snoozed_until: string | null; id: string }[]
): AlarmEntry[] {
  const today = new Date();
  const todayStr = today.toISOString().split("T")[0];
  const entries: AlarmEntry[] = [];

  for (const med of medications) {
    for (const timeStr of med.scheduled_times) {
      const [hours, minutes] = timeStr.split(":").map(Number);
      const scheduledDate = new Date();
      scheduledDate.setHours(hours, minutes, 0, 0);

      const matchingLog = existingLogs.find((log) => {
        if (log.medication_id !== med.id) return false;
        const logDate = new Date(log.scheduled_at);
        const hh = String(logDate.getHours()).padStart(2, "0");
        const mm = String(logDate.getMinutes()).padStart(2, "0");
        return `${hh}:${mm}` === timeStr;
      });

      let status: AlarmEntry["status"] = "pending";
      let logId: string | null = null;
      let snoozedUntil: string | null = null;

      if (matchingLog) {
        logId = matchingLog.id;
        snoozedUntil = matchingLog.snoozed_until;

        if (matchingLog.status === "taken") {
          status = "taken";
        } else if (matchingLog.status === "snoozed") {
          if (
            matchingLog.snoozed_until &&
            new Date(matchingLog.snoozed_until) > new Date()
          ) {
            status = "snoozed";
          } else {
            status = "pending";
          }
        } else if (
          matchingLog.status === "missed" ||
          matchingLog.status === "pending"
        ) {
          status = "pending";
        }
      } else if (scheduledDate.getTime() <= Date.now()) {
        status = "pending";
      } else {
        status = "scheduled";
      }

      entries.push({
        medication_id: med.id,
        medication_name: med.name,
        dosage: med.dosage,
        current_stock: med.current_stock,
        scheduled_time: timeStr,
        scheduled_date: todayStr,
        status,
        local_notification_id: null,
        log_id: logId,
        snoozed_until: snoozedUntil,
      });
    }
  }

  return entries;
}

// ─── Offline Queue ────────────────────────────────────────────

export async function queueOfflineAction(
  action: Omit<OfflineAction, "id" | "created_at">
) {
  try {
    const queue = await readJSON<OfflineAction[]>(FILE_QUEUE, []);
    queue.push({
      ...action,
      id: `offline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      created_at: new Date().toISOString(),
    });
    await writeJSON(FILE_QUEUE, queue);
  } catch (e) {
    console.warn("[AlarmQueue] Failed to queue offline action:", e);
  }
}

export async function syncOfflineQueue(): Promise<void> {
  try {
    const queue = await readJSON<OfflineAction[]>(FILE_QUEUE, []);
    if (queue.length === 0) return;

    const { supabase } = await import("../lib/supabase");
    const remaining: OfflineAction[] = [];

    for (const item of queue) {
      try {
        if (item.action === "update") {
          const { error } = await supabase
            .from(item.table)
            .update(item.payload)
            .eq("id", item.payload.id);
          if (error) throw error;
        } else if (item.action === "insert") {
          const { error } = await supabase
            .from(item.table)
            .insert(item.payload);
          if (error) throw error;
        }
      } catch (e) {
        console.warn(`[AlarmQueue] Failed to sync item ${item.id}:`, e);
        remaining.push(item);
      }
    }

    await writeJSON(FILE_QUEUE, remaining);
  } catch (e) {
    console.warn("[AlarmQueue] Sync failed:", e);
  }
}
