import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from "react-native";
import {
  approveScheduleChangeRequest,
  fetchChangeRequests,
  fetchTeacherChangeRequests,
  rejectScheduleChangeRequest
} from "@/api/schedule";
import { useAuthStore, type AuthState, isAdmin, isDean } from "@/store/authStore";
import type { ChangeRequestStatus, ScheduleChangeRequest } from "@/types";

const STATUS_FILTERS: Array<{ value: ChangeRequestStatus | undefined; label: string }> = [
  { value: undefined, label: "Всі" },
  { value: "pending", label: "В очікуванні" },
  { value: "approved", label: "Схвалені" },
  { value: "rejected", label: "Відхилені" }
];

const ChangeRequestsScreen = () => {
  const user = useAuthStore((state: AuthState) => state.user);
  const [requests, setRequests] = useState<ScheduleChangeRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ChangeRequestStatus | undefined>("pending");

  const canModerate = isAdmin(user?.role) || isDean(user?.role);

  const loadRequests = async (status?: ChangeRequestStatus) => {
    setLoading(true);
    try {
      const data = canModerate
        ? await fetchChangeRequests(status)
        : await fetchTeacherChangeRequests();
      setRequests(data);
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося отримати список запитів");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (canModerate) {
      void loadRequests(statusFilter);
    } else {
      void loadRequests();
    }
  }, [canModerate, statusFilter]);

  const handleApprove = async (id: number) => {
    try {
      await approveScheduleChangeRequest(id, {});
      Alert.alert("Готово", "Запит схвалено");
      void loadRequests(statusFilter);
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося схвалити запит");
    }
  };

  const handleReject = async (id: number) => {
    try {
      await rejectScheduleChangeRequest(id, {});
      Alert.alert("Готово", "Запит відхилено");
      void loadRequests(statusFilter);
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося відхилити запит");
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Запити на зміну</Text>
        {canModerate && (
          <View style={styles.filterRow}>
            {STATUS_FILTERS.map((filter) => {
              const active = filter.value === statusFilter;
              return (
                <TouchableOpacity
                  key={filter.label}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => setStatusFilter(filter.value)}
                >
                  <Text style={[styles.filterLabel, active && styles.filterLabelActive]}>
                    {filter.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 32 }} size="large" />
      ) : (
        <FlatList<ScheduleChangeRequest>
          data={requests}
          keyExtractor={(item: ScheduleChangeRequest) => String(item.id)}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={<Text style={styles.emptyText}>Запитів немає</Text>}
          renderItem={({ item }: { item: ScheduleChangeRequest }) => (
            <View style={styles.card}>
              <Text style={styles.subject}>{item.originalEntry.subject}</Text>
              <Text style={styles.meta}>Викладач: {item.teacherName ?? item.teacherId}</Text>
              <Text style={styles.meta}>Статус: {translateStatus(item.status)}</Text>
              {item.note && <Text style={styles.note}>Примітка: {item.note}</Text>}

              <View style={styles.changesBlock}>
                <Text style={styles.changesTitle}>Запропоновані зміни:</Text>
                {renderChanges(item)}
              </View>

              {canModerate && item.status === "pending" && (
                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.reject]}
                    onPress={() => handleReject(item.id)}
                  >
                    <Text style={styles.actionLabel}>Відхилити</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.approve]}
                    onPress={() => handleApprove(item.id)}
                  >
                    <Text style={styles.actionLabel}>Схвалити</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}
        />
      )}
    </View>
  );
};

const renderChanges = (request: ScheduleChangeRequest) => {
  const { changes } = request;
  const rows: string[] = [];
  if (changes.dayOfWeek !== undefined) {
    rows.push(`День: ${request.originalEntry.dayOfWeek + 1} → ${changes.dayOfWeek + 1}`);
  }
  if (changes.timeSlot) {
    rows.push(`Пара: ${request.originalEntry.timeSlot} → ${changes.timeSlot}`);
  }
  if (changes.weekType) {
    rows.push(`Тиждень: ${request.originalEntry.weekType} → ${changes.weekType}`);
  }
  if (changes.classroom) {
    rows.push(`Аудиторія: ${request.originalEntry.classroom} → ${changes.classroom}`);
  }
  if (changes.lessonType) {
    rows.push(`Тип: ${request.originalEntry.lessonType} → ${changes.lessonType}`);
  }

  if (rows.length === 0) {
    rows.push("Без конкретних змін. Перевірте запис.");
  }

  return (
    <View style={styles.changeList}>
      {rows.map((row) => (
        <Text key={row} style={styles.changeRow}>{row}</Text>
      ))}
    </View>
  );
};

const translateStatus = (status: ChangeRequestStatus) => {
  switch (status) {
    case "pending":
      return "В очікуванні";
    case "approved":
      return "Схвалено";
    case "rejected":
      return "Відхилено";
    default:
      return status;
  }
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
    fontSize: 26,
    fontWeight: "700",
    color: "#111827"
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 16
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#e5e7eb"
  },
  filterChipActive: {
    backgroundColor: "#2563eb"
  },
  filterLabel: {
    color: "#1f2937"
  },
  filterLabelActive: {
    color: "#fff"
  },
  listContent: {
    padding: 24,
    paddingBottom: 48
  },
  emptyText: {
    textAlign: "center",
    marginTop: 40,
    fontSize: 16,
    color: "#6b7280"
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: "#000",
    shadowOpacity: 0.07,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2
  },
  subject: {
    fontSize: 18,
    fontWeight: "600",
    color: "#111827"
  },
  meta: {
    marginTop: 6,
    color: "#4b5563",
    fontSize: 15
  },
  note: {
    marginTop: 12,
    fontSize: 14,
    color: "#111827"
  },
  changesBlock: {
    marginTop: 16
  },
  changesTitle: {
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 8,
    color: "#1f2937"
  },
  changeList: {
    gap: 4
  },
  changeRow: {
    fontSize: 14,
    color: "#374151"
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    marginTop: 20
  },
  actionButton: {
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12
  },
  approve: {
    backgroundColor: "#22c55e"
  },
  reject: {
    backgroundColor: "#ef4444"
  },
  actionLabel: {
    color: "#fff",
    fontWeight: "600"
  }
});

export default ChangeRequestsScreen;
