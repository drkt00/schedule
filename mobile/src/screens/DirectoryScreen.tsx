import { useEffect, useMemo, useState } from "react";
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
import { Picker } from "@react-native-picker/picker";
import {
  createGroup,
  createSubject,
  createSubgroup,
  deleteGroup,
  deleteSubject,
  deleteSubgroup,
  fetchAdminOverview,
  fetchAuditLogs,
  resetUserPassword,
  updateGroup,
  updateSubject,
  updateSubgroup,
  updateUser,
  deleteUser
} from "@/api/admin";
import {
  LESSON_TYPES,
  LESSON_TYPE_LABEL,
  ROLE_LABEL,
  type AdminGroup,
  type AdminSubject,
  type AdminSubgroup,
  type AuditLogEntry,
  type LessonType,
  type Role,
  type User
} from "@/types";

const ADMIN_TABS = [
  { key: "subjects", label: "Предмети" },
  { key: "groups", label: "Групи" },
  { key: "subgroups", label: "Підгрупи" },
  { key: "users", label: "Користувачі" },
  { key: "logs", label: "Журнал" }
] as const;

type AdminTabKey = (typeof ADMIN_TABS)[number]["key"];

const USER_ROLES: Role[] = ["admin", "dean", "teacher", "student"];

const DirectoryScreen = () => {
  const [activeTab, setActiveTab] = useState<AdminTabKey>("subjects");
  const [subjects, setSubjects] = useState<AdminSubject[]>([]);
  const [groups, setGroups] = useState<AdminGroup[]>([]);
  const [subgroups, setSubgroups] = useState<AdminSubgroup[]>([]);
  const [teachers, setTeachers] = useState<User[]>([]);
  const [students, setStudents] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);

  const [subjectName, setSubjectName] = useState("");
  const [subjectLessonType, setSubjectLessonType] = useState<LessonType>(LESSON_TYPES[0]);
  const [editingSubject, setEditingSubject] = useState<AdminSubject | null>(null);

  const [groupCode, setGroupCode] = useState("");
  const [groupName, setGroupName] = useState("");
  const [editingGroup, setEditingGroup] = useState<AdminGroup | null>(null);

  const [selectedGroupForSubgroup, setSelectedGroupForSubgroup] = useState<string | null>(null);
  const [subgroupName, setSubgroupName] = useState("");
  const [subgroupPosition, setSubgroupPosition] = useState("1");
  const [editingSubgroup, setEditingSubgroup] = useState<AdminSubgroup | null>(null);

  const [userFilter, setUserFilter] = useState<"teachers" | "students">("teachers");
  const [userSearch, setUserSearch] = useState("");
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [userFullName, setUserFullName] = useState("");
  const [userGroupId, setUserGroupId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<Role>("teacher");
  const [userSaving, setUserSaving] = useState(false);

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const data = await fetchAdminOverview();
      setSubjects(data.subjects);
      setGroups(data.groups);
      setSubgroups(data.subgroups);
      setTeachers(data.teachers);
      setStudents(data.students);
      if (data.groups.length > 0 && !selectedGroupForSubgroup) {
        setSelectedGroupForSubgroup(data.groups[0].code);
      }
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося завантажити довідники");
    } finally {
      setLoading(false);
    }
  };

  const loadLogs = async () => {
    setLogsLoading(true);
    setLogsError(null);
    try {
      const data = await fetchAuditLogs(150);
      setLogs(data);
    } catch (error) {
      setLogsError("Не вдалося завантажити журнал");
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (groups.length === 0) {
      if (selectedGroupForSubgroup !== null) {
        setSelectedGroupForSubgroup(null);
      }
      return;
    }

    if (!selectedGroupForSubgroup || !groups.some((group) => group.code === selectedGroupForSubgroup)) {
      setSelectedGroupForSubgroup(groups[0].code);
    }
  }, [groups, selectedGroupForSubgroup]);

  useEffect(() => {
    if (activeTab === "logs") {
      void loadLogs();
    }
  }, [activeTab]);

  const resetSubjectForm = () => {
    setSubjectName("");
    setSubjectLessonType(LESSON_TYPES[0]);
    setEditingSubject(null);
  };

  const handleSaveSubject = async () => {
    if (!subjectName.trim()) {
      Alert.alert("Дисципліни", "Вкажіть назву дисципліни");
      return;
    }

    try {
      if (editingSubject) {
        await updateSubject(editingSubject.id, {
          name: subjectName.trim(),
          defaultLessonType: subjectLessonType
        });
      } else {
        await createSubject({
          name: subjectName.trim(),
          defaultLessonType: subjectLessonType
        });
      }
      resetSubjectForm();
      await loadOverview();
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося зберегти дисципліну");
    }
  };

  const handleEditSubject = (subject: AdminSubject) => {
    setEditingSubject(subject);
    setSubjectName(subject.name);
    setSubjectLessonType(subject.defaultLessonType);
  };

  const handleDeleteSubject = (subject: AdminSubject) => {
    Alert.alert("Видалити дисципліну", `Видалити ${subject.name}?`, [
      { text: "Скасувати", style: "cancel" },
      {
        text: "Видалити",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteSubject(subject.id);
            await loadOverview();
          } catch (error) {
            Alert.alert("Помилка", "Не вдалося видалити дисципліну");
          }
        }
      }
    ]);
  };

  const resetGroupForm = () => {
    setGroupCode("");
    setGroupName("");
    setEditingGroup(null);
  };

  const handleSaveGroup = async () => {
    if (!groupCode.trim() || !groupName.trim()) {
      Alert.alert("Групи", "Заповніть код і назву групи");
      return;
    }

    try {
      if (editingGroup) {
        await updateGroup(editingGroup.id, {
          code: groupCode.trim(),
          displayName: groupName.trim()
        });
      } else {
        await createGroup({
          code: groupCode.trim(),
          displayName: groupName.trim()
        });
      }
      resetGroupForm();
      await loadOverview();
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося зберегти групу");
    }
  };

  const handleEditGroup = (group: AdminGroup) => {
    setEditingGroup(group);
    setGroupCode(group.code);
    setGroupName(group.displayName);
  };

  const handleDeleteGroup = (group: AdminGroup) => {
    Alert.alert("Видалити групу", `Видалити ${group.displayName}?`, [
      { text: "Скасувати", style: "cancel" },
      {
        text: "Видалити",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteGroup(group.id);
            await loadOverview();
          } catch (error) {
            Alert.alert("Помилка", "Не вдалося видалити групу");
          }
        }
      }
    ]);
  };

  const resetSubgroupForm = () => {
    setSubgroupName("");
    setSubgroupPosition("1");
    setEditingSubgroup(null);
  };

  const handleSaveSubgroup = async () => {
    const group = groups.find((item: AdminGroup) => item.code === selectedGroupForSubgroup);
    if (!group) {
      Alert.alert("Підгрупи", "Оберіть групу");
      return;
    }
    if (!subgroupName.trim()) {
      Alert.alert("Підгрупи", "Вкажіть назву підгрупи");
      return;
    }
    const position = Number.parseInt(subgroupPosition, 10) || 1;

    try {
      if (editingSubgroup) {
        await updateSubgroup(editingSubgroup.id, {
          name: subgroupName.trim(),
          position
        });
      } else {
        await createSubgroup(group.code, {
          name: subgroupName.trim(),
          position
        });
      }
      resetSubgroupForm();
      await loadOverview();
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося зберегти підгрупу");
    }
  };

  const handleEditSubgroup = (item: AdminSubgroup) => {
    setEditingSubgroup(item);
    setSubgroupName(item.name);
    setSubgroupPosition(String(item.position));
    setSelectedGroupForSubgroup(item.groupId);
  };

  const handleDeleteSubgroup = (item: AdminSubgroup) => {
    Alert.alert("Видалити підгрупу", `Видалити ${item.name}?`, [
      { text: "Скасувати", style: "cancel" },
      {
        text: "Видалити",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteSubgroup(item.id);
            await loadOverview();
          } catch (error) {
            Alert.alert("Помилка", "Не вдалося видалити підгрупу");
          }
        }
      }
    ]);
  };

  const resetUserForm = () => {
    setEditingUser(null);
    setUserFullName("");
    setUserGroupId(null);
    setUserRole("teacher");
  };

  const handleEditUser = (user: User) => {
    setEditingUser(user);
    setUserFullName(user.fullName ?? "");
    setUserGroupId(user.groupId);
    setUserRole(user.role);
  };

  const handleSaveUser = async () => {
    if (!editingUser) {
      return;
    }
    setUserSaving(true);
    try {
      await updateUser(editingUser.id, {
        fullName: userFullName.trim() ? userFullName.trim() : null,
        groupId: userGroupId ?? null,
        role: userRole
      });
      await loadOverview();
      resetUserForm();
      Alert.alert("Готово", "Користувача оновлено");
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося оновити користувача");
    } finally {
      setUserSaving(false);
    }
  };

  const handleDeleteUser = (user: User) => {
    Alert.alert("Видалити користувача", `Видалити ${user.username}?`, [
      { text: "Скасувати", style: "cancel" },
      {
        text: "Видалити",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteUser(user.id);
            await loadOverview();
            if (editingUser?.id === user.id) {
              resetUserForm();
            }
          } catch (error) {
            Alert.alert("Помилка", "Не вдалося видалити користувача");
          }
        }
      }
    ]);
  };

  const handleResetPassword = async (user: User) => {
    try {
      const result = await resetUserPassword(user.id);
      Alert.alert(
        "Пароль оновлено",
        `Новий пароль для ${user.username}:\n${result.password}`
      );
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося скинути пароль користувача");
    }
  };

  const filteredSubgroups = useMemo(() => {
    if (!selectedGroupForSubgroup) {
      return [] as AdminSubgroup[];
    }

    return subgroups.filter((item: AdminSubgroup) => item.groupId === selectedGroupForSubgroup);
  }, [selectedGroupForSubgroup, subgroups]);

  const filteredUsers = useMemo(() => {
    const list = userFilter === "teachers" ? teachers : students;
    const query = userSearch.trim().toLowerCase();
    if (!query) {
      return list;
    }
    return list.filter((user) => {
      const parts = [user.username, user.fullName ?? "", user.role, user.groupId ?? ""];
      return parts.some((part) => part.toLowerCase().includes(query));
    });
  }, [teachers, students, userFilter, userSearch]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Адміністративна панель</Text>

      <View style={styles.tabRow}>
        {ADMIN_TABS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.tabButton, active && styles.tabButtonActive]}
              onPress={() => setActiveTab(tab.key)}
            >
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tab.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {activeTab === "subjects" && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Дисципліни</Text>
            {editingSubject && (
              <TouchableOpacity onPress={resetSubjectForm}>
                <Text style={styles.resetLink}>Створити нову</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.listContainer}>
            {!loading && subjects.length === 0 ? (
              <Text style={styles.emptyText}>Дисциплін немає</Text>
            ) : (
              subjects.map((item: AdminSubject) => (
                <View key={item.id} style={styles.card}>
                  <View>
                    <Text style={styles.cardTitle}>{item.name}</Text>
                    <Text style={styles.cardSubtitle}>
                      Тип: {LESSON_TYPE_LABEL[item.defaultLessonType]}
                    </Text>
                  </View>
                  <View style={styles.cardActions}>
                    <TouchableOpacity onPress={() => handleEditSubject(item)}>
                      <Text style={styles.actionLink}>Редагувати</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleDeleteSubject(item)}>
                      <Text style={[styles.actionLink, styles.dangerLink]}>Видалити</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>

          <View style={styles.form}>
            <TextInput
              placeholder="Назва дисципліни"
              value={subjectName}
              onChangeText={setSubjectName}
              style={styles.input}
            />
            <Picker
              selectedValue={subjectLessonType}
              onValueChange={(value: LessonType) => setSubjectLessonType(value)}
            >
              {LESSON_TYPES.map((type) => (
                <Picker.Item key={type} label={LESSON_TYPE_LABEL[type]} value={type} />
              ))}
            </Picker>
            <TouchableOpacity style={styles.primaryButton} onPress={handleSaveSubject}>
              <Text style={styles.primaryButtonLabel}>
                {editingSubject ? "Оновити дисципліну" : "Додати дисципліну"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {activeTab === "groups" && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Групи</Text>
            {editingGroup && (
              <TouchableOpacity onPress={resetGroupForm}>
                <Text style={styles.resetLink}>Створити нову</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.listContainer}>
            {!loading && groups.length === 0 ? (
              <Text style={styles.emptyText}>Груп немає</Text>
            ) : (
              groups.map((item: AdminGroup) => (
                <View key={item.id} style={styles.card}>
                  <View>
                    <Text style={styles.cardTitle}>{item.displayName}</Text>
                    <Text style={styles.cardSubtitle}>Код: {item.code}</Text>
                  </View>
                  <View style={styles.cardActions}>
                    <TouchableOpacity onPress={() => handleEditGroup(item)}>
                      <Text style={styles.actionLink}>Редагувати</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleDeleteGroup(item)}>
                      <Text style={[styles.actionLink, styles.dangerLink]}>Видалити</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>

          <View style={styles.form}>
            <TextInput
              placeholder="Код групи"
              value={groupCode}
              onChangeText={setGroupCode}
              style={styles.input}
            />
            <TextInput
              placeholder="Назва групи"
              value={groupName}
              onChangeText={setGroupName}
              style={styles.input}
            />
            <TouchableOpacity style={styles.primaryButton} onPress={handleSaveGroup}>
              <Text style={styles.primaryButtonLabel}>
                {editingGroup ? "Оновити групу" : "Додати групу"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {activeTab === "subgroups" && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Підгрупи</Text>
            {editingSubgroup && (
              <TouchableOpacity onPress={resetSubgroupForm}>
                <Text style={styles.resetLink}>Створити нову</Text>
              </TouchableOpacity>
            )}
          </View>

          <Picker
            selectedValue={selectedGroupForSubgroup ?? undefined}
            onValueChange={(value: string) => setSelectedGroupForSubgroup(value)}
          >
            {groups.map((group: AdminGroup) => (
              <Picker.Item key={group.id} label={group.displayName} value={group.code} />
            ))}
          </Picker>

          <View style={styles.listContainer}>
            {!loading && filteredSubgroups.length === 0 ? (
              <Text style={styles.emptyText}>Підгруп немає</Text>
            ) : (
              filteredSubgroups.map((item: AdminSubgroup) => (
                <View key={item.id} style={styles.card}>
                  <View>
                    <Text style={styles.cardTitle}>{item.name}</Text>
                    <Text style={styles.cardSubtitle}>Позиція: {item.position}</Text>
                  </View>
                  <View style={styles.cardActions}>
                    <TouchableOpacity onPress={() => handleEditSubgroup(item)}>
                      <Text style={styles.actionLink}>Редагувати</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleDeleteSubgroup(item)}>
                      <Text style={[styles.actionLink, styles.dangerLink]}>Видалити</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>

          <View style={styles.form}>
            <TextInput
              placeholder="Назва підгрупи"
              value={subgroupName}
              onChangeText={setSubgroupName}
              style={styles.input}
            />
            <TextInput
              placeholder="Позиція"
              keyboardType="numeric"
              value={subgroupPosition}
              onChangeText={setSubgroupPosition}
              style={styles.input}
            />
            <TouchableOpacity style={styles.primaryButton} onPress={handleSaveSubgroup}>
              <Text style={styles.primaryButtonLabel}>
                {editingSubgroup ? "Оновити підгрупу" : "Додати підгрупу"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {activeTab === "users" && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Користувачі</Text>
            {editingUser && (
              <TouchableOpacity onPress={resetUserForm}>
                <Text style={styles.resetLink}>Очистити форму</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.segmentRow}>
            <TouchableOpacity
              style={[styles.segmentButton, userFilter === "teachers" && styles.segmentButtonActive]}
              onPress={() => setUserFilter("teachers")}
            >
              <Text
                style={[styles.segmentLabel, userFilter === "teachers" && styles.segmentLabelActive]}
              >
                Викладачі
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.segmentButton, userFilter === "students" && styles.segmentButtonActive]}
              onPress={() => setUserFilter("students")}
            >
              <Text
                style={[styles.segmentLabel, userFilter === "students" && styles.segmentLabelActive]}
              >
                Студенти
              </Text>
            </TouchableOpacity>
          </View>

          <TextInput
            placeholder="Пошук за логіном чи ім'ям"
            value={userSearch}
            onChangeText={setUserSearch}
            style={styles.input}
          />

          <View style={styles.listContainer}>
            {filteredUsers.length === 0 ? (
              <Text style={styles.emptyText}>Користувачів не знайдено</Text>
            ) : (
              filteredUsers.map((user) => (
                <View key={user.id} style={styles.card}>
                  <View>
                    <Text style={styles.cardTitle}>{user.username}</Text>
                    <Text style={styles.cardSubtitle}>
                      {ROLE_LABEL[user.role]}
                      {user.groupId ? ` • ${user.groupId}` : ""}
                    </Text>
                    {user.fullName ? (
                      <Text style={styles.cardSubtitle}>{user.fullName}</Text>
                    ) : null}
                  </View>
                  <View style={styles.cardActions}>
                    <TouchableOpacity onPress={() => handleEditUser(user)}>
                      <Text style={styles.actionLink}>Редагувати</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleResetPassword(user)}>
                      <Text style={styles.actionLink}>Пароль</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleDeleteUser(user)}>
                      <Text style={[styles.actionLink, styles.dangerLink]}>Видалити</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>

          <View style={styles.form}>
            <Text style={styles.formLabel}>
              {editingUser
                ? `Редагування користувача ${editingUser.username}`
                : "Оберіть користувача зі списку, щоб редагувати"}
            </Text>
            {editingUser ? (
              <>
                <TextInput
                  placeholder="Повне ім'я"
                  value={userFullName}
                  onChangeText={setUserFullName}
                  style={styles.input}
                />
                <Picker selectedValue={userRole} onValueChange={(value: Role) => setUserRole(value)}>
                  {USER_ROLES.map((role) => (
                    <Picker.Item key={role} label={ROLE_LABEL[role]} value={role} />
                  ))}
                </Picker>
                <Picker
                  selectedValue={userGroupId ?? ""}
                  onValueChange={(value: string) => setUserGroupId(value || null)}
                >
                  <Picker.Item label="Без групи" value="" />
                  {groups.map((group) => (
                    <Picker.Item key={group.code} label={group.displayName} value={group.code} />
                  ))}
                </Picker>
                <TouchableOpacity
                  style={styles.primaryButton}
                  onPress={handleSaveUser}
                  disabled={userSaving}
                >
                  <Text style={styles.primaryButtonLabel}>
                    {userSaving ? "Збереження..." : "Зберегти"}
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <Text style={styles.emptyText}>Натисніть на користувача в списку</Text>
            )}
          </View>
        </View>
      )}

      {activeTab === "logs" && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Журнал подій</Text>
            <TouchableOpacity onPress={() => void loadLogs()}>
              <Text style={styles.resetLink}>Оновити</Text>
            </TouchableOpacity>
          </View>

          {logsError && <Text style={styles.errorText}>{logsError}</Text>}
          {logsLoading && <ActivityIndicator style={styles.logsSpinner} />}
          {!logsLoading && logs.length === 0 ? (
            <Text style={styles.emptyText}>Журнал поки що порожній</Text>
          ) : null}

          {!logsLoading && logs.length > 0 && (
            <View style={styles.listContainer}>
              {logs.map((entry) => (
                <View key={entry.id} style={styles.card}>
                  <View>
                    <Text style={styles.cardTitle}>{entry.action}</Text>
                    <Text style={styles.cardSubtitle}>
                      {entry.username ?? "Система"} • {entry.entityType ?? "—"}
                    </Text>
                    <Text style={styles.cardSubtitle}>{entry.details ?? "—"}</Text>
                    <Text style={styles.cardSubtitle}>
                      {new Date(entry.createdAt).toLocaleString("uk-UA")}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 24,
    paddingBottom: 48,
    gap: 24,
    backgroundColor: "#f3f4f6"
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    color: "#111827",
    marginBottom: 12
  },
  section: {
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 20,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    gap: 16
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center"
  },
  sectionTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: "#111827"
  },
  resetLink: {
    color: "#2563eb",
    fontWeight: "600"
  },
  listContainer: {
    gap: 12
  },
  card: {
    backgroundColor: "#f9fafb",
    borderRadius: 16,
    padding: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#e5e7eb"
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#111827"
  },
  cardSubtitle: {
    marginTop: 4,
    color: "#6b7280"
  },
  cardActions: {
    flexDirection: "row",
    gap: 12
  },
  actionLink: {
    color: "#2563eb",
    fontWeight: "600"
  },
  dangerLink: {
    color: "#ef4444"
  },
  emptyText: {
    color: "#6b7280",
    textAlign: "center"
  },
  tabRow: {
    flexDirection: "row",
    backgroundColor: "#e5e7eb",
    padding: 4,
    borderRadius: 16
  },
  tabButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center"
  },
  tabButtonActive: {
    backgroundColor: "#fff",
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2
  },
  tabLabel: {
    color: "#4b5563",
    fontWeight: "600"
  },
  tabLabelActive: {
    color: "#111827"
  },
  segmentRow: {
    flexDirection: "row",
    borderRadius: 16,
    backgroundColor: "#e5e7eb",
    padding: 4
  },
  segmentButton: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: "center"
  },
  segmentButtonActive: {
    backgroundColor: "#fff",
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1
  },
  segmentLabel: {
    color: "#4b5563",
    fontWeight: "600"
  },
  segmentLabelActive: {
    color: "#111827"
  },
  form: {
    gap: 12
  },
  formLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#374151"
  },
  input: {
    backgroundColor: "#f9fafb",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb"
  },
  errorText: {
    color: "#ef4444",
    fontWeight: "600"
  },
  logsSpinner: {
    marginVertical: 16,
    alignSelf: "center"
  },
  primaryButton: {
    backgroundColor: "#2563eb",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center"
  },
  primaryButtonLabel: {
    color: "#fff",
    fontWeight: "700"
  }
});

export default DirectoryScreen;
