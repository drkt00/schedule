import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { isAxiosError } from "axios";
import { useNavigate } from "react-router-dom";
import { loginUser, registerUser } from "../api/auth";
import { useAuthStore } from "../store/authStore";
const AuthPage = () => {
    const navigate = useNavigate();
    const setAuth = useAuthStore((state) => state.setAuth);
    const user = useAuthStore((state) => state.user);
    const token = useAuthStore((state) => state.token);
    const [mode, setMode] = useState("login");
    const [formState, setFormState] = useState({
        username: "",
        password: ""
    });
    const [status, setStatus] = useState(null);
    const [error, setError] = useState(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const resolveRedirectPath = (role) => {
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
            const destination = resolveRedirectPath(user.role);
            if (destination) {
                navigate(destination, { replace: true });
            }
        }
    }, [user, token, navigate]);
    const handleSubmit = async (event) => {
        event.preventDefault();
        setError(null);
        setStatus(null);
        setIsSubmitting(true);
        try {
            if (mode === "login") {
                const { token, user, sessionToken, sessionExpiresAt } = await loginUser({
                    username: formState.username,
                    password: formState.password
                });
                setAuth(user, token, sessionToken, sessionExpiresAt);
                const destination = resolveRedirectPath(user.role);
                if (destination) {
                    setStatus("Вхід успішний. Перенаправляю...");
                    navigate(destination, { replace: true });
                }
                else {
                    setStatus("Вхід успішний. Зверніться до адміністратора для доступу до сторінки.");
                }
            }
            else {
                await registerUser({
                    username: formState.username,
                    password: formState.password
                });
                setStatus("Реєстрація успішна. Тепер увійдіть.");
                setMode("login");
            }
        }
        catch (err) {
            if (isAxiosError(err)) {
                const apiMessage = err.response?.data?.message;
                setError(apiMessage ?? "Помилка запиту до сервера");
            }
            else {
                const message = err instanceof Error ? err.message : "Сталася помилка";
                setError(message);
            }
        }
        finally {
            setIsSubmitting(false);
        }
    };
    const toggleMode = () => {
        setMode((prev) => (prev === "login" ? "register" : "login"));
        setError(null);
        setStatus(null);
    };
    return (_jsx("div", { className: "auth-page", children: _jsxs("div", { className: "auth-card", children: [_jsx("h1", { children: mode === "login" ? "Вхід" : "Реєстрація" }), _jsxs("form", { onSubmit: handleSubmit, className: "auth-form", children: [_jsxs("label", { children: ["\u041B\u043E\u0433\u0456\u043D", _jsx("input", { type: "text", value: formState.username, onChange: (event) => setFormState({ ...formState, username: event.target.value }), required: true })] }), _jsxs("label", { children: ["\u041F\u0430\u0440\u043E\u043B\u044C", _jsx("input", { type: "password", value: formState.password, onChange: (event) => setFormState({ ...formState, password: event.target.value }), required: true })] }), mode === "register" && (_jsx("p", { className: "helper-text", children: "\u041F\u0456\u0441\u043B\u044F \u0440\u0435\u0454\u0441\u0442\u0440\u0430\u0446\u0456\u0457 \u0440\u043E\u043B\u044C \u043F\u0440\u0438\u0437\u043D\u0430\u0447\u0438\u0442\u044C \u0430\u0434\u043C\u0456\u043D\u0456\u0441\u0442\u0440\u0430\u0442\u043E\u0440, \u0430 \u0433\u0440\u0443\u043F\u0443 \u0432\u0438 \u043E\u0431\u0435\u0440\u0435\u0442\u0435 \u0443 \u043F\u0440\u043E\u0444\u0456\u043B\u0456." })), _jsx("button", { type: "submit", className: mode === "login" ? "btn btn--primary" : "btn btn--secondary", disabled: isSubmitting, children: isSubmitting ? "Обробка..." : mode === "login" ? "Увійти" : "Зареєструватися" })] }), _jsx("button", { className: "link-button", onClick: toggleMode, children: mode === "login"
                        ? "Немає акаунта? Зареєструйтеся"
                        : "Вже є акаунт? Увійдіть" }), status && _jsx("p", { className: "status-message", children: status }), error && _jsx("p", { className: "error-message", children: error })] }) }));
};
export default AuthPage;
