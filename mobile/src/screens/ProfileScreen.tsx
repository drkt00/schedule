import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { fetchGroups } from "@/api/meta";
import { updateProfile, logoutSession } from "@/api/auth";
import { useAuthStore, type AuthState } from "@/store/authStore";
import type { AcademicGroup, User } from "@/types";

const ProfileScreen = () => {
  const user = useAuthStore((state: AuthState) => state.user);
  const setUser = useAuthStore((state: AuthState) => state.setUser);
  const clearAuth = useAuthStore((state: AuthState) => state.clearAuth);
  const sessionToken = useAuthStore((state: AuthState) => state.sessionToken);

  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [groupId, setGroupId] = useState(user?.groupId ?? "");
  const [groups, setGroups] = useState<AcademicGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const loadGroups = async () => {
      setLoading(true);
      try {
        const data = await fetchGroups();
        setGroups(data);
      } catch (error) {
        console.warn("Не вдалося отримати перелік груп", error);
      } finally {
        setLoading(false);
      }
    };

    void loadGroups();
  }, []);

  useEffect(() => {
    setFullName(user?.fullName ?? "");
    setGroupId(user?.groupId ?? "");
  }, [user?.fullName, user?.groupId]);

  const handleSave = async () => {
    if (!user) {
      return;
    }

    setSaving(true);
    try {
      const updated = await updateProfile({
        fullName: fullName.trim() ? fullName.trim() : null,
        groupId: groupId.trim() ? groupId.trim() : null
      });
      setUser(updated as User);
      Alert.alert("Профіль", "Зміни збережено");
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося оновити профіль");
    } finally {
      setSaving(false);
    }
  };

  if (!user) {
    return (
      <View style={styles.emptyState}>
        <Text style={styles.emptyText}>Будь ласка, увійдіть, щоб переглянути профіль</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Профіль користувача</Text>

      <View style={styles.section}>
        <Text style={styles.label}>Логін</Text>
        <Text style={styles.value}>{user.username}</Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>Повне ім’я</Text>
        <TextInput
          style={styles.input}
          placeholder="Введіть ПІБ"
          value={fullName}
          onChangeText={setFullName}
        />
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>Навчальна група</Text>
        {loading ? (
          <ActivityIndicator />
        ) : (
          <View style={styles.groupList}>
            {groups.map((group: AcademicGroup) => {
              const active = group.code === groupId;
              return (
                <TouchableOpacity
                  key={group.code}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setGroupId(group.code)}
                >
                  <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>
                    {group.displayName}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>

      <TouchableOpacity style={styles.saveButton} onPress={handleSave} disabled={saving}>
        <Text style={styles.saveButtonLabel}>{saving ? "Збереження…" : "Зберегти"}</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.logoutButton}
        onPress={async () => {
          if (sessionToken) {
            try {
              await logoutSession(sessionToken);
            } catch (error) {
              // ignore network issues during logout
            }
          }
          clearAuth();
        }}
      >
        <Text style={styles.logoutLabel}>Вийти з акаунта</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 24,
    backgroundColor: "#f2f2f7",
    flexGrow: 1
  },
  title: {
    fontSize: 26,
    fontWeight: "700",
    color: "#111827",
    marginBottom: 24
  },
  section: {
    marginBottom: 24
  },
  label: {
    fontSize: 16,
    fontWeight: "500",
    color: "#4b5563",
    marginBottom: 8
  },
  value: {
    fontSize: 18,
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
    flexDirection: "row",
    flexWrap: "wrap",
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
    color: "#111827"
  },
  chipLabelActive: {
    color: "#fff"
  },
  saveButton: {
    backgroundColor: "#2563eb",
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: "center",
    marginBottom: 16
  },
  saveButtonLabel: {
    color: "#fff",
    fontWeight: "600",
    fontSize: 16
  },
  logoutButton: {
    backgroundColor: "#fef2f2",
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: "center"
  },
  logoutLabel: {
    color: "#dc2626",
    fontWeight: "600",
    fontSize: 16
  },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24
  },
  emptyText: {
    fontSize: 18,
    color: "#6b7280",
    textAlign: "center"
  }
});

export default ProfileScreen;
