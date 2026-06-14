import React, { useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Animated,
  TouchableOpacity,
  Dimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { RealtimeNotification } from "../lib/realtime-notifications";

const { width } = Dimensions.get("window");

const CATEGORY_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  medication: "medkit",
  vital: "heart",
  appointment: "calendar",
  system: "notifications",
};

const CATEGORY_COLOR: Record<string, string> = {
  medication: "#7C3AED",
  vital: "#DC2626",
  appointment: "#2563EB",
  system: "#059669",
};

interface Props {
  notification: RealtimeNotification | null;
  onPress?: (notif: RealtimeNotification) => void;
  onDismiss: () => void;
}

export default function NotificationBanner({ notification, onPress, onDismiss }: Props) {
  const translateY = useRef(new Animated.Value(-120)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!notification) {
      Animated.parallel([
        Animated.timing(translateY, { toValue: -120, duration: 250, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0, duration: 250, useNativeDriver: true }),
      ]).start();
      return;
    }

    translateY.setValue(-120);
    opacity.setValue(0);

    Animated.parallel([
      Animated.spring(translateY, { toValue: 0, damping: 15, stiffness: 200, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
  }, [notification]);

  if (!notification) return null;

  const icon = CATEGORY_ICON[notification.category] || "notifications";
  const color = CATEGORY_COLOR[notification.category] || "#059669";

  return (
    <Animated.View style={[styles.container, { transform: [{ translateY }], opacity }]}>
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={() => onPress?.(notification)}
        style={[styles.banner, { borderLeftColor: color }]}
      >
        <View style={[styles.iconWrap, { backgroundColor: color + "18" }]}>
          <Ionicons name={icon} size={18} color={color} />
        </View>
        <View style={styles.textWrap}>
          <Text style={styles.title} numberOfLines={1}>{notification.title}</Text>
          <Text style={styles.body} numberOfLines={2}>{notification.body}</Text>
        </View>
        <TouchableOpacity onPress={onDismiss} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="close" size={16} color="#94A3B8" />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 50,
    left: 16,
    right: 16,
    zIndex: 9999,
    elevation: 20,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 12,
    borderLeftWidth: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 8,
    gap: 10,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  textWrap: { flex: 1 },
  title: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1E293B",
  },
  body: {
    fontSize: 11,
    fontWeight: "500",
    color: "#64748B",
    marginTop: 2,
  },
});
