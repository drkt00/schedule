import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { fetchSchedule } from "@/api/schedule";
import { useAuthStore, type AuthState } from "@/store/authStore";
import {
  ROLE_LABEL,
  TIME_SLOTS,
  WEEK_VARIANTS,
  type ScheduleEntry,
  type WeekVariant
} from "@/types";
import { filterByWeekVariant, groupScheduleByDay, type DayScheduleWithLabel } from "@/utils/schedule";
import { ScheduleEntryCard } from "@/components/ScheduleEntryCard";
import { WeekVariantSwitcher } from "@/components/WeekVariantSwitcher";

const StudentScheduleScreen = () => {
  const navigation = useNavigation();
  const user = useAuthStore((state: AuthState) => state.user);
  const [schedule, setSchedule] = useState<ScheduleEntry[]>([]);
  const [weekVariant, setWeekVariant] = useState<WeekVariant>(WEEK_VARIANTS[0]);
  const [loadingSchedule, setLoadingSchedule] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!user?.groupId) {
      setSchedule([]);
      return;
    }

    const loadSchedule = async () => {
      setLoadingSchedule(true);
      try {
        const data = await fetchSchedule(user.groupId ?? undefined);
        setSchedule(data);
      } catch (error) {
        console.warn("Не вдалося завантажити розклад", error);
      } finally {
        setLoadingSchedule(false);
      }
    };

    void loadSchedule();
  }, [user?.groupId]);

  const groupedSchedule = useMemo<DayScheduleWithLabel[]>(() => {
    const entries = filterByWeekVariant(schedule, weekVariant);
    return groupScheduleByDay(entries);
  }, [schedule, weekVariant]);

  const handleRefresh = async () => {
    if (!user?.groupId) {
      return;
    }
    setRefreshing(true);
    try {
      const data = await fetchSchedule(user.groupId);
      setSchedule(data);
    } catch (error) {
      console.warn("Не вдалося оновити розклад", error);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Мій розклад</Text>
        {user && (
          <Text style={styles.subtitle}>
            {user.fullName ? `${user.fullName} (${ROLE_LABEL[user.role]})` : `${user.username} (${ROLE_LABEL[user.role]})`}
          </Text>
        )}
      </View>
      {!user?.groupId ? (
        <View style={styles.missingGroup}>
          <Text style={styles.emptyHint}>Вкажіть свою навчальну групу у профілі, щоб бачити розклад.</Text>
          <TouchableOpacity
            style={styles.profileButton}
            onPress={() => navigation.navigate("Profile" as never)}
          >
            <Text style={styles.profileButtonText}>Відкрити профіль</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {Boolean(schedule.length) && (
            <WeekVariantSwitcher value={weekVariant} onChange={setWeekVariant} />
          )}

          <FlatList<DayScheduleWithLabel>
            data={groupedSchedule}
            keyExtractor={(item) => String(item.dayOfWeek)}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
            contentContainerStyle={styles.scheduleContainer}
            ListEmptyComponent={
              loadingSchedule ? (
                <ActivityIndicator size="large" />
              ) : (
                <Text style={styles.emptyHint}>Розклад відсутній для обраного тижня.</Text>
              )
            }
            renderItem={({ item }: { item: DayScheduleWithLabel }) => (
              <View style={styles.dayBlock}>
                <Text style={styles.dayTitle}>{item.label}</Text>
                {item.entries.map((entry: ScheduleEntry) => (
                  <ScheduleEntryCard key={entry.id} entry={entry} highlightSlots={TIME_SLOTS} />
                ))}
              </View>
            )}
          />
        </>
      )}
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
    paddingTop: 24
  },
  title: {
    fontSize: 28,
    fontWeight: "600",
    color: "#111827"
  },
  subtitle: {
    marginTop: 8,
    fontSize: 16,
    color: "#4b5563"
  },
  scheduleContainer: {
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
    color: "#111827"
  },
  emptyHint: {
    textAlign: "center",
    color: "#6b7280",
    marginTop: 24,
    fontSize: 16
  },
  missingGroup: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: "center",
    alignItems: "center",
    gap: 20
  },
  profileButton: {
    backgroundColor: "#2563eb",
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 12
  },
  profileButtonText: {
    color: "#fff",
    fontWeight: "600",
    fontSize: 16
  }
});

export default StudentScheduleScreen;
