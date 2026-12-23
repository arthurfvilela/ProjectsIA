import { Ionicons } from '@expo/vector-icons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React, { useMemo } from 'react';

import { useAppContext } from '../context/AppContext';
import { EditorScreen } from '../screens/EditorScreen';
import { HistoryScreen } from '../screens/HistoryScreen';
import { RoutinesScreen } from '../screens/RoutinesScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { TimerScreen } from '../screens/TimerScreen';
import { resolveAppTheme } from '../theme/themeResolver';
import { MainTabParamList, RootStackParamList } from '../types/models';

const Tab = createBottomTabNavigator<MainTabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

type IoniconName = keyof typeof Ionicons.glyphMap;

const TAB_ICONS: Record<
  keyof MainTabParamList,
  { active: IoniconName; inactive: IoniconName }
> = {
  Rotinas: { active: 'list', inactive: 'list-outline' },
  Cronômetro: { active: 'timer', inactive: 'timer-outline' },
  Histórico: { active: 'stats-chart', inactive: 'stats-chart-outline' },
  Ajustes: { active: 'settings', inactive: 'settings-outline' },
};

function MainTabs() {
  const { settings } = useAppContext();
  const theme = useMemo(() => resolveAppTheme(settings), [settings]);

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerStyle: {
          backgroundColor: theme.surface,
          borderBottomColor: theme.border,
          borderBottomWidth: 1,
        },
        headerTintColor: theme.textPrimary,
        headerTitleStyle: { fontWeight: '800' },
        tabBarStyle: {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          borderTopWidth: 1,
          height: 64,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.textSecondary,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
        },
        tabBarIcon: ({ focused, color, size }) => {
          const iconSet = TAB_ICONS[route.name];
          return (
            <Ionicons
              name={focused ? iconSet.active : iconSet.inactive}
              size={size}
              color={color}
            />
          );
        },
      })}
    >
      <Tab.Screen name="Rotinas" component={RoutinesScreen} />
      <Tab.Screen name="Cronômetro" component={TimerScreen} />
      <Tab.Screen name="Histórico" component={HistoryScreen} />
      <Tab.Screen name="Ajustes" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

/**
 * Navegador raiz combinando Stack + Tabs:
 * - MainTabs mantém só as 3 abas de uso diário (Rotinas, Cronômetro, Ajustes).
 * - Editor abre por cima das abas com botão nativo de voltar ao editar ou criar uma rotina.
 */
export function RootNavigator() {
  const { settings } = useAppContext();
  const theme = useMemo(() => resolveAppTheme(settings), [settings]);

  return (
    <Stack.Navigator>
      <Stack.Screen
        name="MainTabs"
        component={MainTabs}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="Editor"
        component={EditorScreen}
        options={({ route }) => ({
          title:
            route.params?.mode === 'create' ? 'Nova Rotina' : 'Editar Rotina',
          headerStyle: {
            backgroundColor: theme.surface,
          },
          headerTintColor: theme.textPrimary,
          headerTitleStyle: { fontWeight: '800' },
          headerBackTitle: 'Voltar',
        })}
      />
    </Stack.Navigator>
  );
}
