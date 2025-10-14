import { FormEvent, useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { changePassword, logoutSession } from "../api/auth";
import { useAuthStore } from "../store/authStore";
import { Role } from "../types";

const resolveRedirectPath = (role: Role): string => {
  switch (role) {
    case "admin":
      return "/admin";
    case "dean":
      return "/dean";
    case "teacher":
      return "/teacher";
    case "student":
    default:
      return "/student";
  }
};

const ChangePasswordPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, token, setAuth, clearAuth, sessionToken } = useAuthStore();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!user || !token) {
      navigate("/", { replace: true });
      return;
    }
    if (!user.mustChangePassword) {
      const fromState = (location.state as { from?: { pathname: string } } | undefined)?.from;
      if (fromState?.pathname) {
        navigate(fromState.pathname, { replace: true });
      } else {
        navigate(resolveRedirectPath(user.role), { replace: true });
      }
    }
  }, [user, token, navigate, location.state]);

  if (!user || !token) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setStatus(null);

    if (newPassword.trim().length < 6) {
      setError("Новий пароль має містити щонайменше 6 символів");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Паролі не співпадають");
      return;
    }

    if (!currentPassword.trim()) {
      setError("Вкажіть поточний пароль");
      return;
    }

    setIsSubmitting(true);
    try {
      const {
        token: nextToken,
        user: nextUser,
        sessionToken: nextSessionToken,
        sessionExpiresAt: nextSessionExpires
      } = await changePassword({
        currentPassword,
        newPassword
      });
      setAuth(nextUser, nextToken, nextSessionToken, nextSessionExpires);
      setStatus("Пароль оновлено");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      navigate(resolveRedirectPath(nextUser.role), { replace: true });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : (err as { response?: { data?: { message?: string } } }).response?.data?.message ??
            "Не вдалося оновити пароль";
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (sessionToken) {
      try {
        await logoutSession(sessionToken);
      } catch (err) {
        // ignore logout errors, session will be cleared locally
      }
    }
    clearAuth();
    navigate("/", { replace: true });
  };

  return (
    <div className="change-password-page">
      <div className="change-password-card">
        <h1>Оновлення пароля</h1>
        <p className="helper-text">
          Адміністратор скинув ваш пароль. Будь ласка, введіть поточний тимчасовий пароль та
          встановіть новий.
        </p>
        <form onSubmit={handleSubmit} className="change-password-form">
          <label>
            Поточний пароль
            <input
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <label>
            Новий пароль
            <input
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              required
              minLength={6}
            />
          </label>
          <label>
            Підтвердження нового пароля
            <input
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              required
              minLength={6}
            />
          </label>
          <button type="submit" className="btn btn--primary" disabled={isSubmitting}>
            {isSubmitting ? "Оновлюємо…" : "Зберегти пароль"}
          </button>
        </form>
        <button type="button" className="btn btn--ghost" onClick={() => void handleLogout()}>
          Вийти з акаунта
        </button>
        {status && <p className="status-message">{status}</p>}
        {error && <p className="error-message">{error}</p>}
      </div>
    </div>
  );
};

export default ChangePasswordPage;
