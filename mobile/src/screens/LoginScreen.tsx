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
import { loginUser } from "@/api/auth";
import { useAuthStore, type AuthState } from "@/store/authStore";
import type { AuthStackParamList } from "@/navigation/types";

export type LoginScreenProps = NativeStackScreenProps<AuthStackParamList, "Login">;

const LoginScreen = ({ navigation }: LoginScreenProps) => {
  const setAuth = useAuthStore((state: AuthState) => state.setAuth);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!username.trim() || !password.trim()) {
      Alert.alert("Увага", "Заповніть обидва поля");
      return;
    }

    setLoading(true);
    try {
      const data = await loginUser({ username: username.trim(), password });
      setAuth(data.user, data.token, data.sessionToken, data.sessionExpiresAt);
    } catch (error) {
      Alert.alert("Помилка", "Не вдалося увійти. Перевірте логін та пароль.");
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
  <Text style={styles.title}>Мій розклад</Text>
        <Text style={styles.subtitle}>Увійдіть, щоб переглядати та керувати розкладом</Text>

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

        <TouchableOpacity style={styles.button} onPress={handleSubmit} disabled={loading}>
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonLabel}>Увійти</Text>}
        </TouchableOpacity>

        <TouchableOpacity onPress={() => navigation.navigate("Register")}>
          <Text style={styles.link}>Немає акаунта? Зареєструйтесь</Text>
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
    fontSize: 32,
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

export default LoginScreen;
