import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { registerUser } from "@/api/auth";
import type { AuthStackParamList } from "@/navigation/types";

export type RegisterScreenProps = NativeStackScreenProps<AuthStackParamList, "Register">;

const RegisterScreen = ({ navigation }: RegisterScreenProps) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!username.trim() || !password.trim()) {
      Alert.alert("Увага", "Заповніть логін та пароль");
      return;
    }
    if (password !== confirm) {
      Alert.alert("Помилка", "Паролі не збігаються");
      return;
    }

    setLoading(true);
    try {
      await registerUser({ username: username.trim(), password });
      Alert.alert("Готово", "Акаунт створено. Увійдіть за допомогою цих даних.", [
        { text: "Добре", onPress: () => navigation.replace("Login") }
      ]);
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося створити акаунт. Спробуйте знову.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.select({ ios: "padding", android: undefined })}
    >
      <View style={styles.card}>
        <Text style={styles.title}>Реєстрація</Text>
        <Text style={styles.subtitle}>Створіть акаунт для роботи з розкладом</Text>

        <TextInput
          placeholder="Логін"
          autoCapitalize="none"
          autoCorrect={false}
          value={username}
          onChangeText={setUsername}
          style={styles.input}
        />
        <TextInput
          placeholder="Пароль"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          style={styles.input}
        />
        <TextInput
          placeholder="Повторіть пароль"
          secureTextEntry
          value={confirm}
          onChangeText={setConfirm}
          style={styles.input}
        />

        <TouchableOpacity style={styles.button} onPress={handleSubmit} disabled={loading}>
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonLabel}>Зареєструватись</Text>}
        </TouchableOpacity>

        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.link}>У мене вже є акаунт</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#2563eb",
    justifyContent: "center",
    paddingHorizontal: 24
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 24,
    padding: 24,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3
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
  input: {
    marginTop: 16,
    backgroundColor: "#f9fafb",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb"
  },
  button: {
    marginTop: 24,
    backgroundColor: "#2563eb",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center"
  },
  buttonLabel: {
    color: "#fff",
    fontWeight: "600",
    fontSize: 16
  },
  link: {
    marginTop: 16,
    color: "#2563eb",
    textAlign: "center",
    fontWeight: "600"
  }
});

export default RegisterScreen;
