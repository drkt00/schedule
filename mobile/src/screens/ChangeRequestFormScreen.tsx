import { useMemo, useState, type ReactNode } from "react";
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
import { createScheduleChangeRequest } from "@/api/schedule";
import type { RootStackParamList } from "@/navigation/types";
import {
  LESSON_TYPES,
  LESSON_TYPE_LABEL,
  TIME_SLOTS,
  WEEK_VARIANT_LABEL,
  WEEK_VARIANTS,
  type LessonType,
  type ScheduleChangeDiff,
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

export type ChangeRequestFormScreenProps = NativeStackScreenProps<
  RootStackParamList,
  "ChangeRequestForm"
>;

const ChangeRequestFormScreen = ({ route, navigation }: ChangeRequestFormScreenProps) => {
  const { entry } = route.params;
  const [dayOfWeek, setDayOfWeek] = useState<number>(entry.dayOfWeek);
  const [timeSlot, setTimeSlot] = useState<TimeSlot>(entry.timeSlot);
  const [weekVariant, setWeekVariant] = useState<WeekVariant>(entry.weekType);
  const [classroom, setClassroom] = useState(entry.classroom);
  const [lessonType, setLessonType] = useState<LessonType>(entry.lessonType);
  const [note, setNote] = useState("");
  const [remove, setRemove] = useState(false);
  const [allowOverlap, setAllowOverlap] = useState(false);
  const [isStreamLecture, setIsStreamLecture] = useState(entry.isStreamLecture ?? false);
  const [subgroupName, setSubgroupName] = useState<string | null>(entry.subgroups?.[0]?.name ?? null);

  const [changeDay, setChangeDay] = useState(false);
  const [changeTime, setChangeTime] = useState(false);
  const [changeWeek, setChangeWeek] = useState(false);
  const [changeClassroom, setChangeClassroom] = useState(false);
  const [changeLessonType, setChangeLessonType] = useState(false);

  const dayLabel = useMemo(() => DAY_OPTIONS.find((option) => option.value === entry.dayOfWeek)?.label ?? "" , [entry.dayOfWeek]);

  const handleSubmit = async () => {
    const changes: ScheduleChangeDiff = {};
    if (changeDay && dayOfWeek !== entry.dayOfWeek) {
      changes.dayOfWeek = dayOfWeek;
    }
    if (changeTime && timeSlot !== entry.timeSlot) {
      changes.timeSlot = timeSlot;
    }
    if (changeWeek && weekVariant !== entry.weekType) {
      changes.weekType = weekVariant;
    }
    if (changeClassroom && classroom.trim() && classroom.trim() !== entry.classroom) {
      changes.classroom = classroom.trim();
    }
    if (changeLessonType && lessonType !== entry.lessonType) {
      changes.lessonType = lessonType;
    }

    if (Object.keys(changes).length === 0 && !remove && !allowOverlap && !isStreamLecture && !note.trim() && !subgroupName) {
      Alert.alert("Запит", "Оберіть щонайменше одну зміну або додайте примітку");
      return;
    }

    try {
      await createScheduleChangeRequest({
        scheduleId: entry.id,
        changes,
        note: note.trim() ? note.trim() : undefined,
        subgroupName: subgroupName ?? undefined,
        allowClassroomOverlap: allowOverlap ? true : undefined,
        isStreamLecture: isStreamLecture ? true : undefined,
        remove: remove ? true : undefined
      });
      Alert.alert("Готово", "Запит відправлено на розгляд", [
        { text: "Добре", onPress: () => navigation.goBack() }
      ]);
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося створити запит на зміну");
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Запит на зміну</Text>
      <Text style={styles.subtitle}>{entry.subject} — {dayLabel}</Text>

      <Section title="Зміна дня">
        <SwitchRow label="Змінити день" value={changeDay} onValueChange={setChangeDay} />
        {changeDay && (
          <Picker selectedValue={dayOfWeek} onValueChange={(value: number) => setDayOfWeek(value)}>
            {DAY_OPTIONS.map((option) => (
              <Picker.Item key={option.value} label={option.label} value={option.value} />
            ))}
          </Picker>
        )}
      </Section>

      <Section title="Зміна часу">
        <SwitchRow label="Змінити пару" value={changeTime} onValueChange={setChangeTime} />
        {changeTime && (
          <Picker selectedValue={timeSlot} onValueChange={(value: TimeSlot) => setTimeSlot(value)}>
            {TIME_SLOTS.map((slot) => (
              <Picker.Item key={slot} label={slot} value={slot} />
            ))}
          </Picker>
        )}
      </Section>

      <Section title="Зміна тижня">
        <SwitchRow label="Змінити варіант" value={changeWeek} onValueChange={setChangeWeek} />
        {changeWeek && (
          <Picker selectedValue={weekVariant} onValueChange={(value: WeekVariant) => setWeekVariant(value)}>
            {WEEK_VARIANTS.map((variant) => (
              <Picker.Item
                key={variant}
                label={WEEK_VARIANT_LABEL[variant]}
                value={variant}
              />
            ))}
          </Picker>
        )}
      </Section>

      <Section title="Аудиторія">
        <SwitchRow label="Змінити аудиторію" value={changeClassroom} onValueChange={setChangeClassroom} />
        {changeClassroom && (
          <TextInput
            placeholder="Нова аудиторія"
            value={classroom}
            onChangeText={setClassroom}
            style={styles.input}
          />
        )}
      </Section>

      <Section title="Тип заняття">
        <SwitchRow label="Змінити тип" value={changeLessonType} onValueChange={setChangeLessonType} />
        {changeLessonType && (
          <Picker selectedValue={lessonType} onValueChange={(value: LessonType) => setLessonType(value)}>
            {LESSON_TYPES.map((type) => (
              <Picker.Item key={type} label={LESSON_TYPE_LABEL[type]} value={type} />
            ))}
          </Picker>
        )}
      </Section>

      <Section title="Додаткові параметри">
        <SwitchRow
          label="Дозволити накладання аудиторій"
          value={allowOverlap}
          onValueChange={setAllowOverlap}
        />
        <SwitchRow
          label="Потокова лекція"
          value={isStreamLecture}
          onValueChange={setIsStreamLecture}
        />
        <SwitchRow label="Видалити заняття" value={remove} onValueChange={setRemove} />
      </Section>

      <Section title="Підгрупа">
        <TextInput
          placeholder="Назва підгрупи (за потреби)"
          value={subgroupName ?? ""}
          onChangeText={(value: string) => setSubgroupName(value.trim() ? value : null)}
          style={styles.input}
        />
      </Section>

      <Section title="Коментар">
        <TextInput
          placeholder="Опишіть причину зміни"
          multiline
          numberOfLines={4}
          value={note}
          onChangeText={setNote}
          style={[styles.input, styles.textArea]}
        />
      </Section>

      <TouchableOpacity style={styles.submitButton} onPress={handleSubmit}>
        <Text style={styles.submitLabel}>Надіслати запит</Text>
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
    backgroundColor: "#f9fafb",
    padding: 24,
    paddingBottom: 48
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    color: "#111827"
  },
  subtitle: {
    marginTop: 8,
    color: "#6b7280",
    fontSize: 16
  },
  section: {
    marginTop: 24,
    padding: 16,
    borderRadius: 16,
    backgroundColor: "#fff",
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 }
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 12,
    color: "#111827"
  },
  switchRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8
  },
  switchLabel: {
    fontSize: 16,
    color: "#374151"
  },
  input: {
    backgroundColor: "#f3f4f6",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    marginTop: 12
  },
  textArea: {
    minHeight: 120,
    textAlignVertical: "top"
  },
  submitButton: {
    marginTop: 32,
    backgroundColor: "#2563eb",
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: "center"
  },
  submitLabel: {
    color: "#fff",
    fontWeight: "700",
    fontSize: 16
  }
});

export default ChangeRequestFormScreen;
