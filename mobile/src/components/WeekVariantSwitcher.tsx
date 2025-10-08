import { memo } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { WEEK_VARIANT_LABEL, WEEK_VARIANTS, type WeekVariant } from "@/types";

interface WeekVariantSwitcherProps {
  value: WeekVariant;
  onChange: (variant: WeekVariant) => void;
}

export const WeekVariantSwitcher = memo(({ value, onChange }: WeekVariantSwitcherProps) => {
  return (
    <View style={styles.container}>
      {WEEK_VARIANTS.map((variant) => {
        const active = value === variant;
        return (
          <TouchableOpacity
            key={variant}
            style={[styles.button, active && styles.buttonActive]}
            onPress={() => onChange(variant)}
          >
            <Text style={[styles.label, active && styles.labelActive]}>
              {WEEK_VARIANT_LABEL[variant]}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    paddingHorizontal: 24,
    gap: 12
  },
  button: {
    flex: 1,
    backgroundColor: "#e5e7eb",
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center"
  },
  buttonActive: {
    backgroundColor: "#2563eb"
  },
  label: {
    color: "#111827",
    fontWeight: "600"
  },
  labelActive: {
    color: "#fff"
  }
});
