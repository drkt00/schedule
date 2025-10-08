import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { fetchGroups } from "@/api/meta";
import { fetchSchedule } from "@/api/schedule";
import { updateProfile } from "@/api/auth";
import { useAuthStore, type AuthState } from "@/store/authStore";
import {
  ROLE_LABEL,
  TIME_SLOTS,
  WEEK_VARIANT_LABEL,
  WEEK_VARIANTS,
  type AcademicGroup,
  type ScheduleEntry,
  type WeekVariant
} from "@/types";
import { filterByWeekVariant, groupScheduleByDay, type DayScheduleWithLabel } from "@/utils/schedule";
import { ScheduleEntryCard } from "@/components/ScheduleEntryCard";
import { WeekVariantSwitcher } from "@/components/WeekVariantSwitcher";

const StudentScheduleScreen = () => {
  const user = useAuthStore((state: AuthState) => state.user);
  const setUser = useAuthStore((state: AuthState) => state.setUser);

  const [groups, setGroups] = useState<AcademicGroup[]>([]);
  const [groupQuery, setGroupQuery] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<string>(user?.groupId ?? "");
  const [schedule, setSchedule] = useState<ScheduleEntry[]>([]);
  const [weekVariant, setWeekVariant] = useState<WeekVariant>(WEEK_VARIANTS[0]);
  const [loadingSchedule, setLoadingSchedule] = useState(false);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [savingGroup, setSavingGroup] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const loadGroups = async () => {
      setLoadingGroups(true);
      try {
        const data = await fetchGroups();
        setGroups(data);
      } catch (error) {
        console.warn("Не вдалося завантажити групи", error);
      } finally {
        setLoadingGroups(false);
      }
    };

    void loadGroups();
  }, []);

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

  const visibleGroups = useMemo<AcademicGroup[]>(() => {
    if (!groupQuery.trim()) {
      return groups;
    }
    const lower = groupQuery.trim().toLowerCase();
    return groups.filter((group: AcademicGroup) =>
      group.displayName.toLowerCase().includes(lower) || group.code.toLowerCase().includes(lower)
    );
  }, [groupQuery, groups]);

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

  const handleSaveGroup = async () => {
    if (!selectedGroup.trim()) {
      Alert.alert("Група", "Оберіть групу перед збереженням");
      return;
    }
    setSavingGroup(true);
    try {
      const updatedUser = await updateProfile({ groupId: selectedGroup.trim() });
      setUser(updatedUser);
      Alert.alert("Профіль", "Групу успішно оновлено");
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося оновити профіль");
    } finally {
      setSavingGroup(false);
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

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Навчальна група</Text>
        <TextInput
          placeholder="Пошук групи"
          value={groupQuery}
          onChangeText={setGroupQuery}
          style={styles.input}
        />
        <FlatList<AcademicGroup>
          data={visibleGroups}
          keyExtractor={(item) => item.code}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.groupList}
          renderItem={({ item }: { item: AcademicGroup }) => {
            const active = item.code === selectedGroup;
            return (
              <TouchableOpacity
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setSelectedGroup(item.code)}
                disabled={savingGroup}
              >
                <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>
                  {item.displayName}
                </Text>
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            loadingGroups ? (
              <ActivityIndicator />
            ) : (
              <Text style={styles.emptyHint}>Немає збігів. Спробуйте інший запит.</Text>
            )
          }
        />
        <TouchableOpacity style={styles.saveButton} onPress={handleSaveGroup} disabled={savingGroup}>
          <Text style={styles.saveButtonText}>{savingGroup ? "Збереження…" : "Зберегти групу"}</Text>
        </TouchableOpacity>
      </View>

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
            <Text style={styles.emptyHint}>
              {user?.groupId
                ? "Розклад відсутній для обраного тижня."
                : "Оберіть групу, щоб переглянути розклад."}
            </Text>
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
  section: {
    marginTop: 24,
    paddingHorizontal: 24
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 12,
    color: "#111827"
  },
  input: {
    backgroundColor: "#fff",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb"
  },
  groupList: {
    marginTop: 12,
    gap: 12
  },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#e5e7eb"
  },
  chipActive: {
    backgroundColor: "#2563eb"
  },
  chipLabel: {
    color: "#111827",
    fontSize: 15
  },
  chipLabelActive: {
    color: "#fff"
  },
  saveButton: {
    marginTop: 16,
    backgroundColor: "#2563eb",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center"
  },
  saveButtonText: {
    color: "#fff",
    fontWeight: "600",
    fontSize: 16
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
  }
});

export default StudentScheduleScreen;
