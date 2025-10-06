import { FormEvent, useEffect, useState } from "react";
import { updateProfile } from "../api/auth";
import { useAuthStore } from "../store/authStore";

const MIN_LENGTH = 3;

const FullNamePrompt = () => {
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const shouldPrompt = useAuthStore((state) => state.shouldPromptFullName);
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (user?.fullName) {
      setFullName(user.fullName);
    } else {
      setFullName("");
    }
  }, [user?.fullName]);

  // Only prompt when explicitly requested (role changed to teacher) and user lacks fullName
  if (!user || user.fullName || user.role !== "teacher" || !shouldPrompt) {
    return null;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setStatus(null);

    const trimmed = fullName.trim();
    if (trimmed.length < MIN_LENGTH) {
      setError("Введіть повне ПІБ (мінімум 3 символи)");
      return;
    }

    setIsSubmitting(true);
    try {
      const updated = await updateProfile({ fullName: trimmed });
      setUser(updated);
      setStatus("Дякуємо! Профіль оновлено.");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося оновити профіль";
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="full-name-overlay" role="dialog" aria-modal="true">
      <div className="full-name-modal">
        <h2>Доповніть профіль</h2>
        <p className="full-name-description">
          Будь ласка, вкажіть свої прізвище, ім'я та по батькові. Ця інформація буде відображатися у розкладі
          та допоможе студентам знайти ваші заняття.
        </p>
        <form onSubmit={handleSubmit} className="full-name-form">
          <label>
            ПІБ повністю
            <input
              type="text"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Наприклад, Іваненко Марія Петрівна"
              required
              minLength={MIN_LENGTH}
              autoFocus
            />
          </label>
          <button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Зберігаємо…" : "Зберегти"}
          </button>
        </form>
        {status && <p className="full-name-status">{status}</p>}
        {error && <p className="full-name-error">{error}</p>}
      </div>
    </div>
  );
};

export default FullNamePrompt;
