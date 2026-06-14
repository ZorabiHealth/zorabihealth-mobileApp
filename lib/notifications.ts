import { Platform } from "react-native";
import * as Device from "expo-device";
import { router } from "expo-router";
import { supabase } from "./supabase";

const RETRY_DELAY_MS = 30_000;
const MAX_RETRIES = 3;

// Detect Expo Go synchronously at module load time using require()
// so we never trigger expo-notifications import in Expo Go on SDK 53+
const _isExpoGo = (() => {
  try {
    const c = require("expo-constants");
    if (c?.default?.appOwnership === "expo") return true;
    if (c?.default?.executionEnvironment === "storeClient") return true;
    if (c?.default?.executionEnvironment === 3) return true;
  } catch {}
  return false;
})();

async function getNotifications(): Promise<typeof import("expo-notifications") | null> {
  if (_isExpoGo) return null;
  return import("expo-notifications");
}

export async function createChannels() {
  if (Platform.OS !== "android") return;

  const Notifications = await getNotifications();
  if (!Notifications) return;

  const categories = ["medication", "vital", "appointment", "system"];
  for (const cat of categories) {
    await Notifications.setNotificationChannelAsync(`zorabihealth_${cat}`, {
      name: cat.charAt(0).toUpperCase() + cat.slice(1),
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#2F6BFF",
    });
  }
}

async function requestNotificationPermission(): Promise<boolean> {
  const Notifications = await getNotifications();
  if (!Notifications) return false;

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;

  if (existing !== "granted") {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== "granted") {
    console.warn("[Notifications] Permission not granted");
    return false;
  }

  return true;
}

async function getExpoPushToken(): Promise<string | null> {
  const hasPermission = await requestNotificationPermission();
  if (!hasPermission) return null;

  const Notifications = await getNotifications();
  if (!Notifications) return null;
  const tokenData = await Notifications.getDevicePushTokenAsync();
  return tokenData.data;
}

function getDeviceName(): string {
  const brand = Device.brand || "";
  const modelName = Device.modelName || "";
  const deviceName = Device.deviceName || "";
  return deviceName || `${brand} ${modelName}`.trim() || "Android Device";
}

async function registerDeviceWithRetry(retriesLeft = MAX_RETRIES): Promise<void> {
  for (let attempt = 1; attempt <= retriesLeft; attempt++) {
    try {
      await registerDevice();
      return;
    } catch (err) {
      console.warn(`[Notifications] Registration attempt ${attempt}/${retriesLeft} failed:`, err);
      if (attempt < retriesLeft) {
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
      }
    }
  }
  console.error("[Notifications] All registration attempts exhausted");
}

export async function registerDevice() {
  const session = (await supabase.auth.getSession()).data.session;
  if (!session) {
    console.log("[Notifications] No session — skipping register");
    return;
  }

  const pushToken = await getExpoPushToken();
  if (!pushToken) throw new Error("Failed to get Expo push token");

  const apiUrl =
    process.env.EXPO_PUBLIC_API_URL || "https://zorabihealth.vercel.app";

  const response = await fetch(`${apiUrl}/api/notifications/mobile-register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({
      transport: "expo_push",
      expo_push_token: pushToken,
      platform: Platform.OS === "ios" ? "ios" : "android",
      device_name: getDeviceName(),
      device_os: Platform.OS + " " + (Platform.Version || ""),
      app_version: "1.0.0",
    }),
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody.error || `HTTP ${response.status}`);
  }

  const result = await response.json();
  if (!result.registered) {
    throw new Error(result.error || "Registration failed");
  }
  console.log("[Notifications] Device registered:", result.device_id);
  try {
    const SecureStore = await import("expo-secure-store");
    await SecureStore.setItemAsync("zorabi_device_registered", "true");
  } catch (e) {
    console.warn("[Notifications] Failed to store registration flag:", e);
  }
}

export async function reportDeliveryStatus(
  notificationId: string,
  status: "delivered" | "clicked"
) {
  const session = (await supabase.auth.getSession()).data.session;
  if (!session) return;

  const apiUrl =
    process.env.EXPO_PUBLIC_API_URL || "https://zorabihealth.vercel.app";

  try {
    await fetch(`${apiUrl}/api/notifications/delivery-status`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        notification_id: notificationId,
        status,
      }),
    });
  } catch (err) {
    console.warn("[Notifications] Failed to report delivery status:", err);
  }
}

export function handleNotificationClick(
  response: import("expo-notifications").NotificationResponse
) {
  const data = response.notification.request.content.data;
  const category = (data?.category as string) || "";
  const notificationId = (data?.notification_id as string) || "";

  if (notificationId) {
    reportDeliveryStatus(notificationId, "clicked");
  }

  if (category === "medication") {
    router.push("/(tabs)/medications");
  } else if (category === "vital") {
    router.push("/(tabs)/vitals");
  }
}

let _initialized = false;
let _tokenListener: { remove: () => void } | null = null;
let _notificationResponseListener: { remove: () => void } | null = null;
let _notificationReceivedListener: { remove: () => void } | null = null;

export async function initNotifications() {
  if (_initialized) return;

  if (_isExpoGo) {
    console.log("[Notifications] Expo Go detected — push notifications not available. Use a development build for push.");
    _initialized = true;
    return;
  }

  _initialized = true;

  const Notifications = await getNotifications();
  if (!Notifications) return;

  try {
    // Set notification handler — runs for every incoming push
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notification.request.content.data;
        const notificationId = (data?.notification_id as string) || "";

        if (notificationId) {
          reportDeliveryStatus(notificationId, "delivered");
        }

        return {
          shouldShowAlert: true,
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        };
      },
    });

    await createChannels();
    await registerDeviceWithRetry();

    _tokenListener = Notifications.addPushTokenListener(async () => {
      console.log("[Notifications] Token refreshed, re-registering device");
      await registerDeviceWithRetry();
    });

    _notificationResponseListener =
      Notifications.addNotificationResponseReceivedListener(
        handleNotificationClick
      );

    const lastResponse = await Notifications.getLastNotificationResponseAsync();
    if (lastResponse) {
      handleNotificationClick(lastResponse);
    }
  } catch (err) {
    console.warn("[Notifications] Init failed:", err);
    _initialized = false;
  }
}

export function cleanupNotifications() {
  if (_tokenListener) {
    _tokenListener.remove();
    _tokenListener = null;
  }
  if (_notificationResponseListener) {
    _notificationResponseListener.remove();
    _notificationResponseListener = null;
  }
  if (_notificationReceivedListener) {
    _notificationReceivedListener.remove();
    _notificationReceivedListener = null;
  }
  _initialized = false;
}
