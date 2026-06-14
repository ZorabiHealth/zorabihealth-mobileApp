import { supabase } from "./supabase";
import type { User } from "@supabase/supabase-js";

export interface NotificationPreferences {
  medication_reminders: boolean;
  vital_alerts: boolean;
  app_notifications: boolean;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
}

const DEFAULTS: NotificationPreferences = {
  medication_reminders: true,
  vital_alerts: true,
  app_notifications: true,
  quiet_hours_start: null,
  quiet_hours_end: null,
};

let cached: NotificationPreferences | null = null;

export async function fetchPreferences(
  user: User
): Promise<NotificationPreferences> {
  if (cached) return cached;

  const { data, error } = await supabase
    .from("notification_preferences")
    .select("medication_reminders, vital_alerts, app_notifications, quiet_hours_start, quiet_hours_end")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("[NotificationPreferences] Fetch error:", error);
    return DEFAULTS;
  }

  const prefs: NotificationPreferences = {
    medication_reminders: data?.medication_reminders ?? DEFAULTS.medication_reminders,
    vital_alerts: data?.vital_alerts ?? DEFAULTS.vital_alerts,
    app_notifications: data?.app_notifications ?? DEFAULTS.app_notifications,
    quiet_hours_start: data?.quiet_hours_start ?? DEFAULTS.quiet_hours_start,
    quiet_hours_end: data?.quiet_hours_end ?? DEFAULTS.quiet_hours_end,
  };

  cached = prefs;
  return prefs;
}

export async function updatePreference(
  user: User,
  key: keyof NotificationPreferences,
  value: boolean | string | null
): Promise<void> {
  const updateData = { [key]: value };

  const { error } = await supabase
    .from("notification_preferences")
    .upsert(
      { user_id: user.id, ...updateData },
      { onConflict: "user_id" }
    );

  if (error) {
    console.error(`[NotificationPreferences] Update error for ${key}:`, error);
    throw error;
  }

  if (cached) {
    (cached as any)[key] = value;
  }
}

export function clearPreferencesCache() {
  cached = null;
}
