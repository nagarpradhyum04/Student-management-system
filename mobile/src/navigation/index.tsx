import { Ionicons } from '@expo/vector-icons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React, { useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Role } from '../api/types';
import { useApp } from '../context/AppContext';
import * as A from '../screens/admin';
import * as Auth from '../screens/auth';
import * as C from '../screens/common';
import * as S from '../screens/student';
import * as T from '../screens/teacher';
import { colors } from '../theme';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
type IconName = keyof typeof Ionicons.glyphMap;
type TabDef = { name: string; label: string; icon: IconName; component: React.ComponentType<any> };

/**
 * Role-based navigation. Each role only gets the tabs and stack screens it is
 * permitted to use; the backend enforces the same rules on every API call.
 */
const TABS: Record<Role, TabDef[]> = {
  student: [
    { name: 'Home', label: 'Home', icon: 'home', component: S.StudentHomeScreen },
    { name: 'Attendance', label: 'Attendance', icon: 'stats-chart', component: S.StudentAttendanceScreen },
    { name: 'CheckIn', label: 'Check-in', icon: 'scan-circle', component: S.CheckInScreen },
    { name: 'Alerts', label: 'Alerts', icon: 'notifications', component: C.NotificationsScreen },
    { name: 'Profile', label: 'Profile', icon: 'person-circle', component: C.ProfileScreen },
  ],
  teacher: [
    { name: 'Home', label: 'Home', icon: 'home', component: T.TeacherHomeScreen },
    { name: 'Courses', label: 'Courses', icon: 'book', component: T.TeacherCoursesScreen },
    { name: 'AtRisk', label: 'At-risk', icon: 'sparkles', component: T.AtRiskScreen },
    { name: 'Alerts', label: 'Alerts', icon: 'notifications', component: C.NotificationsScreen },
    { name: 'Profile', label: 'Profile', icon: 'person-circle', component: C.ProfileScreen },
  ],
  parent: [
    { name: 'Home', label: 'Home', icon: 'home', component: A.ParentHomeScreen },
    { name: 'Alerts', label: 'Alerts', icon: 'notifications', component: C.NotificationsScreen },
    { name: 'Profile', label: 'Profile', icon: 'person-circle', component: C.ProfileScreen },
  ],
  admin: [
    { name: 'Home', label: 'Overview', icon: 'grid', component: A.AdminHomeScreen },
    { name: 'Users', label: 'Users', icon: 'people', component: A.AdminUsersScreen },
    { name: 'Courses', label: 'Courses', icon: 'book', component: A.AdminCoursesScreen },
    { name: 'Logs', label: 'Audit', icon: 'document-text', component: A.AuditLogsScreen },
    { name: 'Profile', label: 'Profile', icon: 'person-circle', component: C.ProfileScreen },
  ],
};

const COMMON_STACK: Record<string, React.ComponentType<any>> = {
  Notifications: C.NotificationsScreen,
  Settings: C.SettingsScreen,
  EditProfile: C.EditProfileScreen,
  ChangePassword: C.ChangePasswordScreen,
};

const ROLE_STACK: Record<Role, Record<string, React.ComponentType<any>>> = {
  student: { CourseHistory: S.CourseHistoryScreen, FaceEnroll: S.FaceEnrollScreen, LeaveList: S.LeaveListScreen, LeaveNew: S.LeaveNewScreen },
  teacher: {
    CourseDetail: T.CourseDetailScreen, StartSession: T.StartSessionScreen, SessionLive: T.SessionLiveScreen,
    ClassScan: T.ClassScanScreen, StudentDetail: T.StudentDetailScreen, LeaveApprovals: T.LeaveApprovalsScreen,
    SendNotice: T.SendNoticeScreen,
  },
  parent: { StudentDetail: T.StudentDetailScreen },
  admin: {
    UserDetail: A.UserDetailScreen, UserCreate: A.UserCreateScreen, CourseEdit: A.CourseEditScreen,
    MlStatus: A.MlStatusScreen, StudentDetail: T.StudentDetailScreen, SessionLive: T.SessionLiveScreen,
  },
};

function RoleTabs({ role }: { role: Role }) {
  const { unread } = useApp();
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarStyle: { borderTopColor: colors.border, backgroundColor: colors.surface, height: 62 + insets.bottom, paddingTop: 6, paddingBottom: 8 + insets.bottom },
        tabBarItemStyle: { height: 48 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      {TABS[role].map((t) => (
        <Tab.Screen
          key={t.name}
          name={t.name}
          component={t.component}
          options={{
            tabBarLabel: t.label,
            tabBarButtonTestID: `tab-${t.name}`,
            tabBarBadge: t.name === 'Alerts' && unread > 0 ? unread : undefined,
            tabBarIcon: ({ color, focused, size }) => (
              <Ionicons name={(focused ? t.icon : `${t.icon}-outline`) as IconName} size={size - 2} color={color} />
            ),
          }}
        />
      ))}
    </Tab.Navigator>
  );
}

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: colors.bg, primary: colors.primary } };

export function RootNavigator() {
  const { ready, user, onboarded } = useApp();
  const [minSplash, setMinSplash] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setMinSplash(false), 1200);
    return () => clearTimeout(t);
  }, []);
  if (!ready || minSplash) return <Auth.SplashScreen />;

  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
        {!user ? (
          <>
            {!onboarded && <Stack.Screen name="Onboarding" component={Auth.OnboardingScreen} />}
            <Stack.Screen name="RoleSelect" component={Auth.RoleSelectScreen} />
            <Stack.Screen name="Login" component={Auth.LoginScreen} />
            <Stack.Screen name="Register" component={Auth.RegisterScreen} />
            <Stack.Screen name="ForgotPassword" component={Auth.ForgotPasswordScreen} />
            <Stack.Screen name="Settings" component={C.SettingsScreen} />
          </>
        ) : (
          <>
            <Stack.Screen name="Main">{() => <RoleTabs role={user.role} />}</Stack.Screen>
            {Object.entries({ ...COMMON_STACK, ...ROLE_STACK[user.role] }).map(([name, comp]) => (
              <Stack.Screen key={name} name={name} component={comp} />
            ))}
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
