import { useEffect, useState, useCallback, useRef } from "react";
import { supabase } from "./supabase";

export interface RealtimeNotification {
  id: string;
  title: string;
  body: string;
  category: string;
  priority: string;
  data: Record<string, unknown>;
  created_at: string;
}

let _channel: ReturnType<typeof supabase.channel> | null = null;

export function useRealtimeNotifications(userId: string | undefined) {
  const [notifications, setNotifications] = useState<RealtimeNotification[]>([]);
  const [latest, setLatest] = useState<RealtimeNotification | null>(null);
  const bannerTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!userId) {
      console.log("[Realtime] No userId — skipping subscription");
      return;
    }

    console.log(`[Realtime] Subscribing to notifications for user: ${userId}`);

    _channel = supabase
      .channel(`mobile-notifications-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          console.log("[Realtime] Notification received:", payload);
          const n = payload.new as Record<string, unknown>;
          const notif: RealtimeNotification = {
            id: n.id as string,
            title: n.title as string,
            body: (n.body as string) || "",
            category: (n.category as string) || "system",
            priority: (n.priority as string) || "normal",
            data: (n.data || {}) as Record<string, unknown>,
            created_at: (n.created_at as string) || new Date().toISOString(),
          };
          setNotifications((prev) => [notif, ...prev]);
          setLatest(notif);

          if (bannerTimeout.current) clearTimeout(bannerTimeout.current);
          bannerTimeout.current = setTimeout(() => setLatest(null), 5000);
        }
      )
      .subscribe((status) => {
        console.log(`[Realtime] Channel status: ${status}`);
      });

    return () => {
      if (_channel) {
        supabase.removeChannel(_channel);
        _channel = null;
      }
      if (bannerTimeout.current) clearTimeout(bannerTimeout.current);
    };
  }, [userId]);

  const dismiss = useCallback(() => {
    setLatest(null);
    if (bannerTimeout.current) clearTimeout(bannerTimeout.current);
  }, []);

  return { notifications, latest, dismiss };
}
