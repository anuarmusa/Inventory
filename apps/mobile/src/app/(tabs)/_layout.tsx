import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IconName } from '../../ui/kit';
import { colors, pageGradient } from '../../ui/styles';

const tab = (title: string, icon: IconName, iconOn: IconName, headerShown = true) => ({
  title,
  headerShown,
  tabBarIcon: ({ color, focused }: { color: unknown; focused: boolean; size: number }) => (
    <Ionicons name={focused ? iconOn : icon} size={22} color={color as string} />
  ),
});

/**
 * The main screens, one tap apart: Home, Supplies, Assets, Activity and Settings. They sit on a soft
 * blue wash that shows through their glass cards; the tab bar is frosted too, and the open tab is
 * marked with a blue tint.
 */
export default function TabsLayout() {
  // Leave room for Android's navigation buttons or gesture bar below the tabs.
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <LinearGradient colors={pageGradient} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }} style={StyleSheet.absoluteFill} />
      <Tabs
        screenOptions={{
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.mute,
          tabBarActiveBackgroundColor: colors.accentSoft,
          tabBarStyle: {
            backgroundColor: 'rgba(255,255,255,0.82)',
            borderTopColor: colors.glassEdge,
            borderTopWidth: 1,
            elevation: 0,
            height: 64 + insets.bottom,
            paddingBottom: insets.bottom + 6,
            paddingTop: 6,
            paddingHorizontal: 6,
          },
          tabBarItemStyle: { borderRadius: 16, marginHorizontal: 2 },
          tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
          headerStyle: { backgroundColor: 'transparent' },
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: '800', fontSize: 24, color: colors.ink },
          sceneStyle: { backgroundColor: 'transparent' },
        }}
      >
        <Tabs.Screen name="index" options={tab('Home', 'home-outline', 'home', false)} />
        <Tabs.Screen name="supplies" options={tab('Supplies', 'basket-outline', 'basket')} />
        <Tabs.Screen name="assets" options={tab('Assets', 'tv-outline', 'tv')} />
        <Tabs.Screen name="activity" options={tab('Activity', 'time-outline', 'time')} />
        <Tabs.Screen name="settings" options={tab('Settings', 'settings-outline', 'settings')} />
      </Tabs>
    </View>
  );
}
