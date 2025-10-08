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
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { fetchGroups } from "@/api/meta";
import { deleteScheduleEntry, fetchSchedule } from "@/api/schedule";
import { ScheduleEntryCard } from "@/components/ScheduleEntryCard";
import { WeekVariantSwitcher } from "@/components/WeekVariantSwitcher";
import {
  TIME_SLOTS,
  WEEK_VARIANTS,
  type AcademicGroup,
  type ScheduleEntry,
  type WeekVariant
} from "@/types";
import { filterByWeekVariant, groupScheduleByDay, type DayScheduleWithLabel } from "@/utils/schedule";
import type { RootStackParamList } from "@/navigation/types";

export type AdminScheduleNavigation = NativeStackNavigationProp<RootStackParamList, "ScheduleEntryForm">;

const AdminScheduleScreen = () => {
  const navigation = useNavigation<AdminScheduleNavigation>();
  const [groups, setGroups] = useState<AcademicGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string>("");
  const [schedule, setSchedule] = useState<ScheduleEntry[]>([]);
  const [weekVariant, setWeekVariant] = useState<WeekVariant>(WEEK_VARIANTS[0]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [loadingSchedule, setLoadingSchedule] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const loadGroups = async () => {
      setLoadingGroups(true);
      try {
        const data = await fetchGroups();
        setGroups(data);
        if (data.length > 0) {
          setSelectedGroup(data[0].code);
        }
      } catch (error) {
        Alert.alert("Помилка", "Не вдалося завантажити групи");
      } finally {
        setLoadingGroups(false);
      }
    };

    void loadGroups();
  }, []);

  useEffect(() => {
    if (!selectedGroup) {
      setSchedule([]);
      return;
    }
    const loadSchedule = async () => {
      setLoadingSchedule(true);
      try {
        const data = await fetchSchedule(selectedGroup);
        setSchedule(data);
      } catch (error) {
        Alert.alert("Помилка", "Не вдалося завантажити розклад");
      } finally {
        setLoadingSchedule(false);
      }
    };

    void loadSchedule();
  }, [selectedGroup]);

  const groupedSchedule = useMemo<DayScheduleWithLabel[]>(() => {
    const entries = filterByWeekVariant(schedule, weekVariant);
    return groupScheduleByDay(entries);
  }, [schedule, weekVariant]);

  const handleRefresh = async () => {
    if (!selectedGroup) {
      return;
    }
    setRefreshing(true);
    try {
      const data = await fetchSchedule(selectedGroup);
      setSchedule(data);
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося оновити розклад");
    } finally {
      setRefreshing(false);
    }
  };

  const handleDelete = (entry: ScheduleEntry) => {
    Alert.alert(
      "Видалити заняття",
      "Ви впевнені, що хочете видалити цей запис?",
      [
        { text: "Скасувати", style: "cancel" },
        {
          text: "Видалити",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteScheduleEntry(entry.id);
              Alert.alert("Готово", "Заняття видалено");
              void handleRefresh();
            } catch (error) {
              Alert.alert("Помилка", "Не вдалося видалити заняття");
            }
          }
        }
      ]
    );
  };

  const handleAdd = () => {
    if (!selectedGroup) {
      Alert.alert("Групи", "Оберіть групу перед додаванням заняття");
      return;
    }
    navigation.navigate("ScheduleEntryForm", { groupId: selectedGroup });
  };

  const handleEdit = (entry: ScheduleEntry) => {
    if (!selectedGroup) {
      return;
    }
    navigation.navigate("ScheduleEntryForm", { groupId: selectedGroup, entry });
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Керування розкладом</Text>
        <TouchableOpacity style={styles.addButton} onPress={handleAdd}>
          <Text style={styles.addLabel}>Додати заняття</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.groupSelector}>
        <Text style={styles.sectionTitle}>Групи</Text>
        {loadingGroups ? (
          <ActivityIndicator />
        ) : (
          <FlatList<AcademicGroup>
            data={groups}
            horizontal
            keyExtractor={(item: AcademicGroup) => item.code}
            contentContainerStyle={styles.groupList}
            renderItem={({ item }: { item: AcademicGroup }) => {
              const active = item.code === selectedGroup;
              return (
                <TouchableOpacity
                  style={[styles.groupChip, active && styles.groupChipActive]}
                  onPress={() => setSelectedGroup(item.code)}
                >
                  <Text style={[styles.groupLabel, active && styles.groupLabelActive]}>
                    {item.displayName}
                  </Text>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={<Text style={styles.emptyText}>Групи відсутні</Text>}
          />
        )}
      </View>

      {Boolean(schedule.length) && (
        <WeekVariantSwitcher value={weekVariant} onChange={setWeekVariant} />
      )}

      <FlatList<DayScheduleWithLabel>
        data={groupedSchedule}
        keyExtractor={(item: DayScheduleWithLabel) => `${item.dayOfWeek}`}
        contentContainerStyle={styles.scheduleContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        ListEmptyComponent={
          loadingSchedule ? (
            <ActivityIndicator style={{ marginTop: 32 }} />
          ) : (
            <Text style={styles.emptyText}>Оберіть групу, щоб переглянути розклад</Text>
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
                onPress={handleEdit}
                onLongPress={handleDelete}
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
    backgroundColor: "#f3f4f6"
  },
  header: {
    paddingHorizontal: 24,
    paddingTop: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  title: {
    fontSize: 26,
    fontWeight: "700",
    color: "#111827"
  },
  addButton: {
    backgroundColor: "#2563eb",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12
  },
  addLabel: {
    color: "#fff",
    fontWeight: "600"
  },
  groupSelector: {
    marginTop: 16,
    paddingHorizontal: 24
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 12,
    color: "#1f2937"
  },
  groupList: {
    gap: 12
  },
  groupChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#e5e7eb"
  },
  groupChipActive: {
    backgroundColor: "#2563eb"
  },
  groupLabel: {
    color: "#1f2937"
  },
  groupLabelActive: {
    color: "#fff"
  },
  scheduleContent: {
    padding: 24,
    paddingBottom: 48
  },
  emptyText: {
    textAlign: "center",
    marginTop: 32,
    fontSize: 16,
    color: "#6b7280"
  },
  dayBlock: {
    marginBottom: 24
  },
  dayTitle: {
    fontSize: 20,
    fontWeight: "600",
    marginBottom: 12,
    color: "#111827"
  }
});

export default AdminScheduleScreen;
