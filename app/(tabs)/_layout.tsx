import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../constants/Colors';
import { Platform } from 'react-native';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

const TAB_ITEMS: {
  name: string;
  title: string;
  iconFocused: IoniconsName;
  iconDefault: IoniconsName;
}[] = [
  {
    name: 'index',
    title: 'Home',
    iconFocused: 'home',
    iconDefault: 'home-outline',
  },
  {
    name: 'medications',
    title: 'Meds',
    iconFocused: 'medical',
    iconDefault: 'medical-outline',
  },
  {
    name: 'vitals',
    title: 'Vitals',
    iconFocused: 'heart',
    iconDefault: 'heart-outline',
  },
  {
    name: 'settings',
    title: 'Settings',
    iconFocused: 'settings',
    iconDefault: 'settings-outline',
  },
];

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: Colors.tabBar.active,
        tabBarInactiveTintColor: Colors.tabBar.inactive,
        tabBarStyle: {
          backgroundColor: Colors.tabBar.background,
          borderTopColor: Colors.tabBar.border,
          borderTopWidth: 1,
          height: Platform.OS === 'ios' ? 88 : 64,
          paddingBottom: Platform.OS === 'ios' ? 28 : 8,
          paddingTop: 8,
          elevation: 12,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -2 },
          shadowOpacity: 0.06,
          shadowRadius: 8,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      {TAB_ITEMS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarIcon: ({ focused, color, size }) => (
              <Ionicons
                name={focused ? tab.iconFocused : tab.iconDefault}
                size={size}
                color={color}
              />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
