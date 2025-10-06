import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { updateProfile } from "../api/auth";
import { useAuthStore } from "../store/authStore";
const MIN_LENGTH = 3;
const FullNamePrompt = () => {
    const user = useAuthStore((state) => state.user);
    const setUser = useAuthStore((state) => state.setUser);
    const shouldPrompt = useAuthStore((state) => state.shouldPromptFullName);
    const [fullName, setFullName] = useState("");
    const [error, setError] = useState(null);
    const [status, setStatus] = useState(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    useEffect(() => {
        if (user?.fullName) {
            setFullName(user.fullName);
        }
        else {
            setFullName("");
        }
    }, [user?.fullName]);
    // Only prompt when explicitly requested (role changed to teacher) and user lacks fullName
    if (!user || user.fullName || user.role !== "teacher" || !shouldPrompt) {
        return null;
    }
    const handleSubmit = async (event) => {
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
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося оновити профіль";
            setError(message);
        }
        finally {
            setIsSubmitting(false);
        }
    };
    return (_jsx("div", { className: "full-name-overlay", role: "dialog", "aria-modal": "true", children: _jsxs("div", { className: "full-name-modal", children: [_jsx("h2", { children: "\u0414\u043E\u043F\u043E\u0432\u043D\u0456\u0442\u044C \u043F\u0440\u043E\u0444\u0456\u043B\u044C" }), _jsx("p", { className: "full-name-description", children: "\u0411\u0443\u0434\u044C \u043B\u0430\u0441\u043A\u0430, \u0432\u043A\u0430\u0436\u0456\u0442\u044C \u0441\u0432\u043E\u0457 \u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0435, \u0456\u043C'\u044F \u0442\u0430 \u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456. \u0426\u044F \u0456\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0456\u044F \u0431\u0443\u0434\u0435 \u0432\u0456\u0434\u043E\u0431\u0440\u0430\u0436\u0430\u0442\u0438\u0441\u044F \u0443 \u0440\u043E\u0437\u043A\u043B\u0430\u0434\u0456 \u0442\u0430 \u0434\u043E\u043F\u043E\u043C\u043E\u0436\u0435 \u0441\u0442\u0443\u0434\u0435\u043D\u0442\u0430\u043C \u0437\u043D\u0430\u0439\u0442\u0438 \u0432\u0430\u0448\u0456 \u0437\u0430\u043D\u044F\u0442\u0442\u044F." }), _jsxs("form", { onSubmit: handleSubmit, className: "full-name-form", children: [_jsxs("label", { children: ["\u041F\u0406\u0411 \u043F\u043E\u0432\u043D\u0456\u0441\u0442\u044E", _jsx("input", { type: "text", value: fullName, onChange: (event) => setFullName(event.target.value), placeholder: "\u041D\u0430\u043F\u0440\u0438\u043A\u043B\u0430\u0434, \u0406\u0432\u0430\u043D\u0435\u043D\u043A\u043E \u041C\u0430\u0440\u0456\u044F \u041F\u0435\u0442\u0440\u0456\u0432\u043D\u0430", required: true, minLength: MIN_LENGTH, autoFocus: true })] }), _jsx("button", { type: "submit", disabled: isSubmitting, children: isSubmitting ? "Зберігаємо…" : "Зберегти" })] }), status && _jsx("p", { className: "full-name-status", children: status }), error && _jsx("p", { className: "full-name-error", children: error })] }) }));
};
export default FullNamePrompt;
