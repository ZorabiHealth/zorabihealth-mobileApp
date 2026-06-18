import { supabase } from "./supabase";
import { File, Paths } from "expo-file-system";

const LAST_SYNC_FILE = "zh_last_sync_time.json";

async function readSyncMeta<T>(fallback: T): Promise<T> {
  try {
    const file = new File(Paths.document, LAST_SYNC_FILE);
    if (!(file as any).exists) return fallback;
    const raw = await file.text();
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function writeSyncMeta(data: unknown): Promise<void> {
  try {
    const file = new File(Paths.document, LAST_SYNC_FILE);
    (file as any).write(JSON.stringify(data));
  } catch (e) {
    console.warn("[RealtimeSync] Failed to write sync meta:", e);
  }
}

export async function getDeviceId(): Promise<string> {
  try {
    const meta = await readSyncMeta<{ deviceId: string }>({ deviceId: "" });
    if (meta.deviceId) return meta.deviceId;
    const deviceId = `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await writeSyncMeta({ ...meta, deviceId });
    return deviceId;
  } catch {
    return `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

export async function getLastSyncTime(): Promise<string> {
  try {
    const meta = await readSyncMeta<{ lastSyncTime: string }>({ lastSyncTime: "" });
    return meta.lastSyncTime || new Date(0).toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}

export async function setLastSyncTime(time: string): Promise<void> {
  try {
    const meta = await readSyncMeta<{ deviceId?: string; lastSyncTime?: string }>({});
    await writeSyncMeta({ ...meta, lastSyncTime: time });
  } catch (e) {
    console.warn("[RealtimeSync] Failed to save last sync time:", e);
  }
}

interface MedicationLogEvent {
  id: string;
  medication_id: string;
  medication_name: string;
  status: string;
  taken_at: string;
  scheduled_at: string;
  dose: string;
}

export function subscribeToMedicationLogs(
  userId: string,
  onLogInserted: (log: MedicationLogEvent) => void
) {
  return supabase
    .channel(`medication-logs-${userId}`)
    .on(
      "postgres_changes" as any,
      {
        event: "INSERT",
        schema: "public",
        table: "medication_logs",
        filter: `user_id=eq.${userId}`,
      },
      (payload: any) => {
        onLogInserted(payload.new as MedicationLogEvent);
      }
    )
    .subscribe();
}

export async function reconcileMissedEvents(
  userId: string,
  deviceId: string
): Promise<MedicationLogEvent[]> {
  const lastSync = await getLastSyncTime();
  const { data } = await supabase
    .from("medication_logs")
    .select("*")
    .in(
      "medication_id",
      (
        await supabase
          .from("medications")
          .select("id")
          .eq("user_id", userId)
      ).data?.map((m: any) => m.id) || []
    )
    .eq("status", "taken")
    .gt("taken_at", lastSync);

  const logs = (data || []) as unknown as MedicationLogEvent[];
  await setLastSyncTime(new Date().toISOString());
  return logs;
}
