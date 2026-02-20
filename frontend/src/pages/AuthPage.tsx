import { FormEvent, useEffect, useState } from "react";
import { isAxiosError } from "axios";
import { useNavigate } from "react-router-dom";
import { loginGuest, loginUser, registerUser } from "../api/auth";
import { useAuthStore } from "../store/authStore";
import { Role } from "../types";

interface FormState {
  username: string;
  password: string;
}

const AuthPage = () => {
  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const [mode, setMode] = useState<"login" | "register">("login");

  const [formState, setFormState] = useState<FormState>({
    username: "",
    password: ""
  });
  const [rememberMe, setRememberMe] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resolveRedirectPath = (role: Role): string | null => {
    switch (role) {
      case "admin":
        return "/admin";
      case "dean":
        return "/dean";
      case "teacher":
        return "/teacher";
      case "student":
        return "/student";
      default:
        return null;
    }
  };

  useEffect(() => {
    if (user && token) {
      if (user.mustChangePassword) {
        navigate("/change-password", { replace: true });
        return;
      }
      const destination = resolveRedirectPath(user.role);
      if (destination) {
        navigate(destination, { replace: true });
      }
    }
  }, [user, token, navigate]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setStatus(null);
    setIsSubmitting(true);

    try {
      if (mode === "login") {
        const { token, user, sessionToken, sessionExpiresAt } = await loginUser({
          username: formState.username,
          password: formState.password,
          rememberMe
        });
        setAuth(user, token, sessionToken, sessionExpiresAt);
        if (user.mustChangePassword) {
          setStatus("Потрібно встановити новий пароль. Перенаправляємо...");
          navigate("/change-password", { replace: true });
        } else {
          const destination = resolveRedirectPath(user.role);
          if (destination) {
            setStatus("Вхід успішний. Перенаправляю...");
            navigate(destination, { replace: true });
          } else {
            setStatus("Вхід успішний. Зверніться до адміністратора для доступу до сторінки.");
          }
        }
      } else {
        await registerUser({
          username: formState.username,
          password: formState.password
        });
        setStatus("Реєстрація успішна. Тепер увійдіть.");
        setMode("login");
      }
    } catch (err: unknown) {
      if (isAxiosError(err)) {
        const apiMessage = (err.response?.data as { message?: string } | undefined)?.message;
        setError(apiMessage ?? "Помилка запиту до сервера");
      } else {
        const message = err instanceof Error ? err.message : "Сталася помилка";
        setError(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleMode = () => {
    setMode((prev) => (prev === "login" ? "register" : "login"));
    setError(null);
    setStatus(null);
  };

  const handleGuestLogin = async () => {
    setError(null);
    setStatus(null);
    setIsSubmitting(true);

    try {
      const { token, user, sessionToken, sessionExpiresAt } = await loginGuest();
      setAuth(user, token, sessionToken, sessionExpiresAt);
      setStatus("Гостьовий доступ активовано. Перенаправляю...");
      navigate("/student", { replace: true });
    } catch (err: unknown) {
      if (isAxiosError(err)) {
        const apiMessage = (err.response?.data as { message?: string } | undefined)?.message;
        setError(apiMessage ?? "Помилка запиту до сервера");
      } else {
        const message = err instanceof Error ? err.message : "Сталася помилка";
        setError(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1>{mode === "login" ? "Вхід" : "Реєстрація"}</h1>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Логін
            <input
              type="text"
              value={formState.username}
              onChange={(event) => setFormState({ ...formState, username: event.target.value })}
              required
            />
          </label>
          <label>
            Пароль
            <input
              type="password"
              value={formState.password}
              onChange={(event) => setFormState({ ...formState, password: event.target.value })}
              required
            />
          </label>
          <label className="auth-checkbox">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
            />
            <span>Remember me</span>
          </label>
          {mode === "register" && (
            <p className="helper-text">
              Після реєстрації роль призначить адміністратор, а групу ви оберете у профілі.
            </p>
          )}
          <button type="submit" className={mode === "login" ? "btn btn--primary" : "btn btn--secondary"} disabled={isSubmitting}>
            {isSubmitting ? "Обробка..." : mode === "login" ? "Увійти" : "Зареєструватися"}
          </button>
        </form>
        <button className="link-button" onClick={toggleMode}>
          {mode === "login"
            ? "Немає акаунта? Зареєструйтеся"
            : "Вже є акаунт? Увійдіть"}
        </button>
        <button
          type="button"
          className="btn btn--ghost auth-guest-button"
          onClick={() => void handleGuestLogin()}
          disabled={isSubmitting}
        >
          Увійти як гість
        </button>
        {status && <p className="status-message">{status}</p>}
        {error && <p className="error-message">{error}</p>}
      </div>
    </div>
  );
};

export default AuthPage;
