import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import AuthPage from "./pages/AuthPage";
import ScheduleEditorPage from "./pages/ScheduleEditorPage";
import ProtectedRoute from "./components/ProtectedRoute";
import AdminPage from "./pages/AdminPage";
import TeacherSchedulePage from "./pages/TeacherSchedulePage";
import DeanPage from "./pages/DeanPage";
import StudentSchedulePage from "./pages/StudentSchedulePage";
import ChangePasswordPage from "./pages/ChangePasswordPage";
import { useAuthStore } from "./store/authStore";
import { fetchStudyCalendarSettings } from "./api/meta";
import { applyStudyCalendarSettings } from "./utils/dateHelpers";

const App = () => {
  const token = useAuthStore((state) => state.token);

  useEffect(() => {
    if (!token) {
      return;
    }

    let cancelled = false;

    const loadStudyCalendarSettings = async () => {
      try {
        const settings = await fetchStudyCalendarSettings();
        if (!cancelled) {
          applyStudyCalendarSettings(settings);
        }
      } catch (error) {
        // keep local defaults if settings are unavailable
      }
    };

    void loadStudyCalendarSettings();

    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<AuthPage />} />
        <Route
          path="/editor"
          element={
            <ProtectedRoute requiredRoles={["admin", "dean"]}>
              <ScheduleEditorPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teacher"
          element={
            <ProtectedRoute requiredRoles={["teacher"]}>
              <TeacherSchedulePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/student"
          element={
            <ProtectedRoute requiredRoles={["student"]}>
              <StudentSchedulePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dean"
          element={
            <ProtectedRoute requiredRoles={["dean"]}>
              <DeanPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <AdminPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/change-password"
          element={
            <ProtectedRoute requiredRoles={["admin", "dean", "teacher", "student"]}>
              <ChangePasswordPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
