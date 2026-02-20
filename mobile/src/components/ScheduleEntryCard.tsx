import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { ScheduleEntry, TimeSlot } from "@/types";
import { LESSON_TYPE_LABEL } from "@/types";

interface ScheduleEntryCardProps {
  entry: ScheduleEntry;
  onPress?: (entry: ScheduleEntry) => void;
  onLongPress?: (entry: ScheduleEntry) => void;
  highlightSlots?: readonly TimeSlot[];
}

export const ScheduleEntryCard = memo(
  ({ entry, onPress, onLongPress, highlightSlots }: ScheduleEntryCardProps) => {
    const isHighlighted = highlightSlots?.includes(entry.timeSlot) ?? false;

    return (
      <Pressable
        style={[styles.card, isHighlighted && styles.highlightedCard]}
        onPress={onPress ? () => onPress(entry) : undefined}
        onLongPress={onLongPress ? () => onLongPress(entry) : undefined}
      >
        <View style={styles.row}>
          <Text style={styles.subject}>{entry.subject}</Text>
          <Text style={styles.time}>{entry.timeSlot}</Text>
        </View>
        <Text style={styles.details}>{entry.classroom}</Text>
        <Text style={styles.details}>{entry.teacherName ?? entry.teacherId}</Text>
        <Text style={styles.meta}>{LESSON_TYPE_LABEL[entry.lessonType]}</Text>
        {entry.comment ? <Text style={styles.comment}>Коментар: {entry.comment}</Text> : null}
        {entry.subgroups && entry.subgroups.length > 0 && (
          <View style={styles.subgroups}>
            {entry.subgroups.map((subgroup, index) => (
              <View key={subgroup.name ?? index} style={styles.subgroup}>
                <Text style={styles.subgroupName}>{subgroup.name ?? `Підгр. ${index + 1}`}</Text>
                <Text style={styles.subgroupDetails}>{subgroup.classroom}</Text>
              </View>
            ))}
          </View>
        )}
      </Pressable>
    );
  }
);

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2
  },
  highlightedCard: {
    borderColor: "#2563eb",
    borderWidth: 1
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  subject: {
    fontSize: 18,
    fontWeight: "600",
    color: "#111827"
  },
  time: {
    fontSize: 14,
    color: "#2563eb",
    fontWeight: "600"
  },
  details: {
    marginTop: 6,
    fontSize: 15,
    color: "#4b5563"
  },
  meta: {
    marginTop: 6,
    fontSize: 13,
    color: "#6b7280"
  },
  comment: {
    marginTop: 8,
    fontSize: 13,
    color: "#334155",
    lineHeight: 18
  },
  subgroups: {
    marginTop: 12,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  subgroup: {
    backgroundColor: "#eff6ff",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999
  },
  subgroupName: {
    fontSize: 13,
    color: "#1d4ed8",
    fontWeight: "500"
  },
  subgroupDetails: {
    fontSize: 12,
    color: "#3b82f6"
  }
});
