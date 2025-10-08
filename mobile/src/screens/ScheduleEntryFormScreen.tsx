import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { Picker } from "@react-native-picker/picker";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  createScheduleEntry,
  fetchGroupSubgroups,
  updateScheduleEntry
} from "@/api/schedule";
import { fetchSubjects } from "@/api/meta";
import { searchTeachers } from "@/api/meta";
import type { RootStackParamList } from "@/navigation/types";
import {
  LESSON_TYPES,
  LESSON_TYPE_LABEL,
  ScheduleApplyMode,
  TIME_SLOTS,
  WEEK_VARIANT_LABEL,
  WEEK_VARIANTS,
  type GroupSubgroupDefinition,
  type LessonType,
  type SchedulePayload,
  type ScheduleSubgroup,
  type Subject,
  type TeacherSummary,
  type TimeSlot,
  type WeekVariant
} from "@/types";

const DAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: "Понеділок" },
  { value: 1, label: "Вівторок" },
  { value: 2, label: "Середа" },
  { value: 3, label: "Четвер" },
  { value: 4, label: "П’ятниця" },
  { value: 5, label: "Субота" }
];

export type ScheduleEntryFormScreenProps = NativeStackScreenProps<
  RootStackParamList,
  "ScheduleEntryForm"
>;

interface EditableSubgroup extends ScheduleSubgroup {
  id?: number;
}

const ScheduleEntryFormScreen = ({ route, navigation }: ScheduleEntryFormScreenProps) => {
  const { groupId, entry } = route.params;
  const isEdit = Boolean(entry);

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subjectName, setSubjectName] = useState(entry?.subject ?? "");
  const [teacherId, setTeacherId] = useState(entry?.teacherId ?? "");
  const [teacherName, setTeacherName] = useState(entry?.teacherName ?? "");
  const [teacherQuery, setTeacherQuery] = useState("");
  const [teacherSuggestions, setTeacherSuggestions] = useState<Array<{ id: string; label: string }>>([]);

  const [classroom, setClassroom] = useState(entry?.classroom ?? "");
  const [dayOfWeek, setDayOfWeek] = useState<number>(entry?.dayOfWeek ?? 0);
  const [timeSlot, setTimeSlot] = useState<TimeSlot>(entry?.timeSlot ?? TIME_SLOTS[0]);
  const [weekVariant, setWeekVariant] = useState<WeekVariant>(entry?.weekType ?? WEEK_VARIANTS[0]);
  const [lessonType, setLessonType] = useState(entry?.lessonType ?? LESSON_TYPES[0]);
  const [applyMode, setApplyMode] = useState<ScheduleApplyMode>("current");
  const [isStreamLecture, setIsStreamLecture] = useState<boolean>(entry?.isStreamLecture ?? false);
  const [allowOverlap, setAllowOverlap] = useState<boolean>(false);
  const [subgroups, setSubgroups] = useState<EditableSubgroup[]>(() => entry?.subgroups ?? []);
  const [availableSubgroups, setAvailableSubgroups] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const loadSubjects = async () => {
      try {
        const data = await fetchSubjects();
        setSubjects(data);
        if (!subjectName && data.length > 0) {
          const first = data[0];
          setSubjectName(first.name);
          setLessonType(first.defaultLessonType);
        } else if (subjectName) {
          const match = data.find((subject: Subject) => subject.name === subjectName);
          if (match) {
            setLessonType(match.defaultLessonType);
          }
        }
      } catch (error) {
        Alert.alert("Помилка", "Не вдалося завантажити дисципліни");
      }
    };

    void loadSubjects();
  }, [subjectName]);

  useEffect(() => {
    const loadSubgroups = async () => {
      try {
  const definitions = await fetchGroupSubgroups(groupId);
  setAvailableSubgroups(definitions.map((item: GroupSubgroupDefinition) => item.name));
      } catch (error) {
        // optional
      }
    };

    void loadSubgroups();
  }, [groupId]);

  useEffect(() => {
    if (teacherQuery.trim().length < 2) {
      setTeacherSuggestions([]);
      return;
    }

    const timeout = setTimeout(async () => {
      try {
        const results = await searchTeachers(teacherQuery.trim(), 5);
        setTeacherSuggestions(
          results.map((teacher: TeacherSummary) => ({
            id: teacher.username,
            label: teacher.fullName ? `${teacher.fullName} (${teacher.username})` : teacher.username
          }))
        );
      } catch (error) {
        setTeacherSuggestions([]);
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [teacherQuery]);

  const handleAddSubgroup = () => {
    setSubgroups((current: EditableSubgroup[]) => [
      ...current,
      {
        name: availableSubgroups[current.length] ?? `Підгр. ${current.length + 1}`,
        subject: subjectName,
        teacherId,
        classroom,
        lessonType
      }
    ]);
  };

  const handleSubgroupChange = (index: number, changes: Partial<EditableSubgroup>) => {
    setSubgroups((current: EditableSubgroup[]) =>
      current.map((item: EditableSubgroup, idx: number) => (idx === index ? { ...item, ...changes } : item))
    );
  };

  const handleRemoveSubgroup = (index: number) => {
    setSubgroups((current: EditableSubgroup[]) =>
      current.filter((_item: EditableSubgroup, idx: number) => idx !== index)
    );
  };

  const subjectOptions = useMemo(
    () =>
      subjects.map((subject: Subject) => ({
        value: subject.name,
        label: subject.name
      })),
    [subjects]
  );

  const handleSubmit = async () => {
    if (!subjectName.trim() || !teacherId.trim() || !classroom.trim()) {
      Alert.alert("Помилка", "Заповніть предмет, викладача та аудиторію");
      return;
    }

    setLoading(true);
    const payload: SchedulePayload = {
      groupId,
      subject: subjectName.trim(),
      teacherId: teacherId.trim(),
      teacherName: teacherName.trim() ? teacherName.trim() : undefined,
      classroom: classroom.trim(),
      dayOfWeek,
      timeSlot,
      weekType: weekVariant,
      lessonType,
      isStreamLecture: isStreamLecture,
      allowClassroomOverlap: allowOverlap,
      subgroups:
        subgroups.length > 0
          ? subgroups.map((item: EditableSubgroup) => ({
              name: item.name ?? undefined,
              subject: item.subject,
              teacherId: item.teacherId,
              classroom: item.classroom,
              lessonType: item.lessonType
            }))
          : undefined
    };

    try {
      if (isEdit && entry) {
        await updateScheduleEntry(entry.id, payload, applyMode);
        Alert.alert("Готово", "Заняття оновлено", [{ text: "Добре", onPress: () => navigation.goBack() }]);
      } else {
        await createScheduleEntry(payload, applyMode);
        Alert.alert("Готово", "Заняття створено", [{ text: "Добре", onPress: () => navigation.goBack() }]);
      }
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося зберегти заняття");
    } finally {
      setLoading(false);
    }
  };

  const handleSelectTeacherSuggestion = (suggestion: { id: string; label: string }) => {
    setTeacherId(suggestion.id);
    setTeacherName(suggestion.label);
    setTeacherQuery("");
    setTeacherSuggestions([]);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>{isEdit ? "Редагувати заняття" : "Нове заняття"}</Text>
      <Text style={styles.subtitle}>Група: {groupId}</Text>

      <Section title="Дисципліна">
        <Picker
          selectedValue={subjectName || (subjectOptions[0]?.value ?? "")}
          onValueChange={(value: string) => {
            setSubjectName(value);
            const subject = subjects.find((item: Subject) => item.name === value);
            if (subject) {
              setLessonType(subject.defaultLessonType);
            }
          }}
        >
          {subjectOptions.map((option: { value: string; label: string }) => (
            <Picker.Item key={option.value} label={option.label} value={option.value} />
          ))}
        </Picker>
      </Section>

      <Section title="Викладач">
        <TextInput
          placeholder="Логін викладача"
          value={teacherId}
          onChangeText={setTeacherId}
          style={styles.input}
        />
        <TextInput
          placeholder="Ім’я викладача (необов’язково)"
          value={teacherName}
          onChangeText={setTeacherName}
          style={styles.input}
        />
        <TextInput
          placeholder="Пошук викладачів"
          value={teacherQuery}
          onChangeText={setTeacherQuery}
          style={styles.input}
        />
        {teacherSuggestions.length > 0 && (
          <View style={styles.suggestionList}>
            {teacherSuggestions.map((suggestion: { id: string; label: string }) => (
              <TouchableOpacity
                key={suggestion.id}
                style={styles.suggestionItem}
                onPress={() => handleSelectTeacherSuggestion(suggestion)}
              >
                <Text style={styles.suggestionText}>{suggestion.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </Section>

      <Section title="Час та місце">
        <Picker selectedValue={dayOfWeek} onValueChange={(value: number) => setDayOfWeek(value)}>
          {DAY_OPTIONS.map((option) => (
            <Picker.Item key={option.value} label={option.label} value={option.value} />
          ))}
        </Picker>
        <Picker selectedValue={timeSlot} onValueChange={(value: TimeSlot) => setTimeSlot(value)}>
          {TIME_SLOTS.map((slot) => (
            <Picker.Item key={slot} label={slot} value={slot} />
          ))}
        </Picker>
        <Picker selectedValue={weekVariant} onValueChange={(value: WeekVariant) => setWeekVariant(value)}>
          {WEEK_VARIANTS.map((variant) => (
            <Picker.Item key={variant} label={WEEK_VARIANT_LABEL[variant]} value={variant} />
          ))}
        </Picker>
        <TextInput
          placeholder="Аудиторія"
          value={classroom}
          onChangeText={setClassroom}
          style={styles.input}
        />
      </Section>

      <Section title="Налаштування">
        <Picker selectedValue={lessonType} onValueChange={(value: LessonType) => setLessonType(value)}>
          {LESSON_TYPES.map((type) => (
            <Picker.Item key={type} label={LESSON_TYPE_LABEL[type]} value={type} />
          ))}
        </Picker>
        <SwitchRow
          label="Потокова лекція"
          value={isStreamLecture}
          onValueChange={setIsStreamLecture}
        />
        <SwitchRow
          label="Дозволити накладання аудиторій"
          value={allowOverlap}
          onValueChange={setAllowOverlap}
        />
        <Picker selectedValue={applyMode} onValueChange={(value: ScheduleApplyMode) => setApplyMode(value)}>
          <Picker.Item label="Поточний тиждень" value="current" />
          <Picker.Item label="Наступний тиждень" value="following" />
        </Picker>
      </Section>

      <Section title="Підгрупи">
        {subgroups.map((subgroup: EditableSubgroup, index: number) => (
          <View key={`${subgroup.name ?? index}-${index}`} style={styles.subgroupCard}>
            <Text style={styles.subgroupTitle}>Підгрупа {index + 1}</Text>
            <TextInput
              placeholder="Назва"
              value={subgroup.name ?? ""}
              onChangeText={(value: string) => handleSubgroupChange(index, { name: value })}
              style={styles.input}
            />
            <TextInput
              placeholder="Предмет"
              value={subgroup.subject}
              onChangeText={(value: string) => handleSubgroupChange(index, { subject: value })}
              style={styles.input}
            />
            <TextInput
              placeholder="Викладач"
              value={subgroup.teacherId}
              onChangeText={(value: string) => handleSubgroupChange(index, { teacherId: value })}
              style={styles.input}
            />
            <TextInput
              placeholder="Аудиторія"
              value={subgroup.classroom}
              onChangeText={(value: string) => handleSubgroupChange(index, { classroom: value })}
              style={styles.input}
            />
            <Picker
              selectedValue={subgroup.lessonType}
              onValueChange={(value: LessonType) => handleSubgroupChange(index, { lessonType: value })}
            >
              {LESSON_TYPES.map((type) => (
                <Picker.Item key={type} label={LESSON_TYPE_LABEL[type]} value={type} />
              ))}
            </Picker>
            <TouchableOpacity
              style={styles.removeSubgroup}
              onPress={() => handleRemoveSubgroup(index)}
            >
              <Text style={styles.removeSubgroupText}>Видалити підгрупу</Text>
            </TouchableOpacity>
          </View>
        ))}
        <TouchableOpacity style={styles.addSubgroup} onPress={handleAddSubgroup}>
          <Text style={styles.addSubgroupText}>Додати підгрупу</Text>
        </TouchableOpacity>
      </Section>

      <TouchableOpacity style={styles.submitButton} onPress={handleSubmit} disabled={loading}>
        <Text style={styles.submitLabel}>{loading ? "Збереження…" : "Зберегти"}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <View style={styles.section}>
    <Text style={styles.sectionTitle}>{title}</Text>
    {children}
  </View>
);

interface SwitchRowProps {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}

const SwitchRow = ({ label, value, onValueChange }: SwitchRowProps) => (
  <View style={styles.switchRow}>
    <Text style={styles.switchLabel}>{label}</Text>
    <Switch value={value} onValueChange={onValueChange} />
  </View>
);

const styles = StyleSheet.create({
  container: {
    padding: 24,
    paddingBottom: 48,
    backgroundColor: "#f3f4f6",
    gap: 16
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    color: "#111827"
  },
  subtitle: {
    fontSize: 16,
    color: "#6b7280"
  },
  section: {
    marginTop: 16,
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 16,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 }
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#111827",
    marginBottom: 12
  },
  input: {
    backgroundColor: "#f9fafb",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    marginTop: 12
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12
  },
  switchLabel: {
    fontSize: 16,
    color: "#374151"
  },
  subgroupCard: {
    backgroundColor: "#f8fafc",
    padding: 12,
    borderRadius: 12,
    marginTop: 12
  },
  subgroupTitle: {
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 8,
    color: "#1f2937"
  },
  removeSubgroup: {
    marginTop: 12,
    alignSelf: "flex-end"
  },
  removeSubgroupText: {
    color: "#ef4444",
    fontWeight: "600"
  },
  addSubgroup: {
    marginTop: 16,
    alignItems: "center",
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#2563eb"
  },
  addSubgroupText: {
    color: "#2563eb",
    fontWeight: "600"
  },
  suggestionList: {
    marginTop: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    overflow: "hidden"
  },
  suggestionItem: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6"
  },
  suggestionText: {
    color: "#111827"
  },
  submitButton: {
    marginTop: 24,
    backgroundColor: "#2563eb",
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: "center"
  },
  submitLabel: {
    color: "#fff",
    fontWeight: "700",
    fontSize: 16
  }
});

export default ScheduleEntryFormScreen;
