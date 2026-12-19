import { Tabs } from 'expo-router';
import React from 'react';
import { HomeIcon, UserIcon } from '@/components/Icons';
import { theme } from '@/theme';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.muted,
        tabBarStyle: {
          backgroundColor: theme.colors.white,
          borderTopColor: theme.colors.border,
          height: 64,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '700',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Daftar Domba',
          tabBarIcon: ({ color, size }) => <HomeIcon color={color} size={size ?? 22} />,
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: 'Akun & Timbangan',
          tabBarIcon: ({ color, size }) => <UserIcon color={color} size={size ?? 22} />,
        }}
      />
    </Tabs>
  );
}
