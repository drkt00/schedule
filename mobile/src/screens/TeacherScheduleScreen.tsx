import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  ScrollView,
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

const DAY_FILTERS: Array<{ value: number; label: string }> = [
  { value: 0, label: "Понеділок" },
  { value: 1, label: "Вівторок" },
  { value: 2, label: "Середа" },
  { value: 3, label: "Четвер" },
  { value: 4, label: "П’ятниця" },
  { value: 5, label: "Субота" },
  { value: 6, label: "Неділя" }
];

const TeacherScheduleScreen = () => {
  const navigation = useNavigation<TeacherScheduleScreenNavigation>();
  const user = useAuthStore((state: AuthState) => state.user);
  const [schedule, setSchedule] = useState<ScheduleEntry[]>([]);
  const [weekVariant, setWeekVariant] = useState<WeekVariant>(WEEK_VARIANTS[0]);
  const [selectedDay, setSelectedDay] = useState<number | "all">("all");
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

  const visibleSchedule = useMemo(() => {
    if (selectedDay === "all") {
      return groupedSchedule;
    }
    const existing = groupedSchedule.find((item) => item.dayOfWeek === selectedDay);
    if (existing) {
      return [existing];
    }
    const fallback = DAY_FILTERS.find((item) => item.value === selectedDay);
    return fallback
      ? [
          {
            dayOfWeek: fallback.value,
            label: fallback.label,
            entries: []
          }
        ]
      : [];
  }, [groupedSchedule, selectedDay]);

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
        <Text style={styles.title}>Мій розклад</Text>
        {user?.fullName && <Text style={styles.subtitle}>{user.fullName}</Text>}
      </View>

      {Boolean(schedule.length) && (
        <View style={styles.switchers}>
          <WeekVariantSwitcher value={weekVariant} onChange={setWeekVariant} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.dayFilterScroll}
            contentContainerStyle={styles.dayFilter}
          >
            <TouchableOpacity
              style={[styles.dayChip, selectedDay === "all" && styles.dayChipActive]}
              onPress={() => setSelectedDay("all")}
            >
              <Text style={[styles.dayChipLabel, selectedDay === "all" && styles.dayChipLabelActive]}>
                Усі дні
              </Text>
            </TouchableOpacity>
            {DAY_FILTERS.map((item) => (
              <TouchableOpacity
                key={item.value}
                style={[styles.dayChip, selectedDay === item.value && styles.dayChipActive]}
                onPress={() => setSelectedDay(item.value)}
              >
                <Text
                  style={[
                    styles.dayChipLabel,
                    selectedDay === item.value && styles.dayChipLabelActive
                  ]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      <FlatList<DayScheduleWithLabel>
        data={visibleSchedule}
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
  switchers: {
    paddingTop: 8,
    paddingHorizontal: 24
  },
  dayFilter: {
    flexDirection: "row",
    paddingVertical: 12
  },
  dayFilterScroll: {
    marginTop: 12
  },
  dayChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#e5e7eb",
    marginRight: 12
  },
  dayChipActive: {
    backgroundColor: "#2563eb"
  },
  dayChipLabel: {
    color: "#1f2937",
    fontWeight: "600"
  },
  dayChipLabelActive: {
    color: "#fff"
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
