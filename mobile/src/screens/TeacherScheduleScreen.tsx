import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from "react-native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useNavigation } from "@react-navigation/native";
import { fetchTeacherSchedule } from "@/api/schedule";
import { WeekVariantSwitcher } from "@/components/WeekVariantSwitcher";
import { ScheduleEntryCard } from "@/components/ScheduleEntryCard";
import { useAuthStore, type AuthState } from "@/store/authStore";
import {
  TIME_SLOTS,
  WEEK_VARIANTS,
  type ScheduleEntry,
  type WeekVariant
} from "@/types";
import { filterByWeekVariant, groupScheduleByDay, type DayScheduleWithLabel } from "@/utils/schedule";
import type { RootStackParamList } from "@/navigation/types";

export type TeacherScheduleScreenNavigation = NativeStackNavigationProp<
  RootStackParamList,
  "ChangeRequestForm"
>;

const TeacherScheduleScreen = () => {
  const navigation = useNavigation<TeacherScheduleScreenNavigation>();
  const user = useAuthStore((state: AuthState) => state.user);
  const [schedule, setSchedule] = useState<ScheduleEntry[]>([]);
  const [weekVariant, setWeekVariant] = useState<WeekVariant>(WEEK_VARIANTS[0]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const loadSchedule = async () => {
      setLoading(true);
      try {
        const data = await fetchTeacherSchedule("self");
        setSchedule(data);
      } catch (error) {
        Alert.alert("Помилка", "Не вдалося завантажити розклад викладача");
      } finally {
        setLoading(false);
      }
    };

    void loadSchedule();
  }, []);

  const groupedSchedule = useMemo<DayScheduleWithLabel[]>(() => {
    const entries = filterByWeekVariant(schedule, weekVariant);
    return groupScheduleByDay(entries);
  }, [schedule, weekVariant]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const data = await fetchTeacherSchedule("self");
      setSchedule(data);
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося оновити розклад");
    } finally {
      setRefreshing(false);
    }
  };

  const handleCreateChangeRequest = (entry: ScheduleEntry) => {
    navigation.navigate("ChangeRequestForm", { entry });
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Розклад викладача</Text>
        {user?.fullName && <Text style={styles.subtitle}>{user.fullName}</Text>}
      </View>

      {Boolean(schedule.length) && (
        <WeekVariantSwitcher value={weekVariant} onChange={setWeekVariant} />
      )}

      <FlatList<DayScheduleWithLabel>
        data={groupedSchedule}
        keyExtractor={(item: DayScheduleWithLabel) => String(item.dayOfWeek)}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="large" />
          ) : (
            <Text style={styles.emptyText}>Розклад поки що відсутній.</Text>
          )
        }
        renderItem={({ item }: { item: DayScheduleWithLabel }) => (
          <View style={styles.dayBlock}>
            <Text style={styles.dayTitle}>{item.label}</Text>
            {item.entries.map((entry: ScheduleEntry) => (
              <ScheduleEntryCard
                key={entry.id}
                entry={entry}
                highlightSlots={TIME_SLOTS}
                onLongPress={handleCreateChangeRequest}
                onPress={handleCreateChangeRequest}
              />
            ))}
          </View>
        )}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f2f2f7"
  },
  header: {
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 12
  },
  title: {
    fontSize: 26,
    fontWeight: "700",
    color: "#111827"
  },
  subtitle: {
    marginTop: 6,
    fontSize: 16,
    color: "#6b7280"
  },
  content: {
    padding: 24,
    paddingBottom: 48
  },
  dayBlock: {
    marginBottom: 24
  },
  dayTitle: {
    fontSize: 20,
    fontWeight: "600",
    marginBottom: 12,
    color: "#1f2937"
  },
  emptyText: {
    textAlign: "center",
    marginTop: 40,
    color: "#6b7280",
    fontSize: 16
  }
});

export default TeacherScheduleScreen;
