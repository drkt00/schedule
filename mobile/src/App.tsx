import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import LoginScreen from "@/screens/LoginScreen";
import RegisterScreen from "@/screens/RegisterScreen";
import StudentScheduleScreen from "@/screens/StudentScheduleScreen";
import TeacherScheduleScreen from "@/screens/TeacherScheduleScreen";
import AdminScheduleScreen from "@/screens/AdminScheduleScreen";
import ChangeRequestsScreen from "@/screens/ChangeRequestsScreen";
import DirectoryScreen from "@/screens/DirectoryScreen";
import ProfileScreen from "@/screens/ProfileScreen";
import ChangeRequestFormScreen from "@/screens/ChangeRequestFormScreen";
import ScheduleEntryFormScreen from "@/screens/ScheduleEntryFormScreen";
import {
  useAuthStore,
  isAdmin,
  isDean,
  isTeacher,
  type AuthState
} from "@/store/authStore";
import {
  type AppTabParamList,
  type AuthStackParamList,
  type RootStackParamList
} from "@/navigation/types";

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const RootStack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<AppTabParamList>();

const AuthNavigator = () => (
  <AuthStack.Navigator screenOptions={{ headerShown: false }}>
    <AuthStack.Screen name="Login" component={LoginScreen} />
    <AuthStack.Screen name="Register" component={RegisterScreen} />
  </AuthStack.Navigator>
);

const TabsNavigator = () => {
  const user = useAuthStore((state: AuthState) => state.user);
  const role = user?.role;
  const isStudentRole = role === "student";
  const isTeacherRole = isTeacher(role);
  const isDeanRole = isDean(role);
  const isAdminRole = isAdmin(role);

  const showStudentSchedule = isStudentRole || isAdminRole;
  const showTeacherSchedule = isTeacherRole || isAdminRole;
  const showAdminEditor = isAdminRole || isDeanRole;
  const showChangeRequests = isTeacherRole || isAdminRole || isDeanRole;
  const showDirectory = isAdminRole;

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#2563eb",
        tabBarInactiveTintColor: "#9ca3af",
        tabBarStyle: { backgroundColor: "#fff", borderTopColor: "#e5e7eb" },
        tabBarLabelStyle: { fontWeight: "600", fontSize: 12, marginBottom: 4 },
        tabBarItemStyle: { paddingVertical: 6 },
        tabBarIcon: () => null,
        tabBarHideOnKeyboard: true
      }}
    >
      {showStudentSchedule && (
        <Tab.Screen
          name="StudentSchedule"
          component={StudentScheduleScreen}
          options={{ title: isStudentRole ? "Мій розклад" : "Студенти" }}
        />
      )}
      {showTeacherSchedule && (
        <Tab.Screen
          name="TeacherSchedule"
          component={TeacherScheduleScreen}
          options={{ title: "Мій розклад" }}
        />
      )}
      {showAdminEditor && (
        <Tab.Screen
          name="AdminSchedule"
          component={AdminScheduleScreen}
          options={{ title: "Редактор" }}
        />
      )}
      {showChangeRequests && (
        <Tab.Screen
          name="ChangeRequests"
          component={ChangeRequestsScreen}
          options={{ title: "Запити" }}
        />
      )}
      {showDirectory && (
        <Tab.Screen
          name="Directory"
          component={DirectoryScreen}
          options={{ title: "Довідники" }}
        />
      )}
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: "Профіль" }} />
    </Tab.Navigator>
  );
};

const AppNavigator = () => {
  const token = useAuthStore((state: AuthState) => state.token);
  const user = useAuthStore((state: AuthState) => state.user);
  const isAuthenticated = Boolean(token && user);

  if (!isAuthenticated) {
    return <AuthNavigator />;
  }

  return (
    <RootStack.Navigator>
      <RootStack.Screen name="Tabs" component={TabsNavigator} options={{ headerShown: false }} />
      <RootStack.Screen
        name="ChangeRequestForm"
        component={ChangeRequestFormScreen}
        options={{ title: "Запит на зміну" }}
      />
      <RootStack.Screen
        name="ScheduleEntryForm"
        component={ScheduleEntryFormScreen}
        options={{ title: "Заняття" }}
      />
    </RootStack.Navigator>
  );
};

const AppTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: "#ffffff"
  }
};

const App = () => {
  return (
    <SafeAreaProvider>
      <NavigationContainer theme={AppTheme}>
        <AppNavigator />
      </NavigationContainer>
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
};

export default App;
