import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import AuthPage from "./pages/AuthPage";
import ScheduleEditorPage from "./pages/ScheduleEditorPage";
import ProtectedRoute from "./components/ProtectedRoute";
import AdminPage from "./pages/AdminPage";
import TeacherSchedulePage from "./pages/TeacherSchedulePage";
import DeanPage from "./pages/DeanPage";
import StudentSchedulePage from "./pages/StudentSchedulePage";
const App = () => {
    return (_jsx(BrowserRouter, { children: _jsxs(Routes, { children: [_jsx(Route, { path: "/", element: _jsx(AuthPage, {}) }), _jsx(Route, { path: "/editor", element: _jsx(ProtectedRoute, { requiredRoles: ["admin", "dean"], children: _jsx(ScheduleEditorPage, {}) }) }), _jsx(Route, { path: "/teacher", element: _jsx(ProtectedRoute, { requiredRoles: ["teacher"], children: _jsx(TeacherSchedulePage, {}) }) }), _jsx(Route, { path: "/student", element: _jsx(ProtectedRoute, { requiredRoles: ["student"], children: _jsx(StudentSchedulePage, {}) }) }), _jsx(Route, { path: "/dean", element: _jsx(ProtectedRoute, { requiredRoles: ["dean"], children: _jsx(DeanPage, {}) }) }), _jsx(Route, { path: "/admin", element: _jsx(ProtectedRoute, { requiredRoles: ["admin"], children: _jsx(AdminPage, {}) }) }), _jsx(Route, { path: "*", element: _jsx(Navigate, { to: "/", replace: true }) })] }) }));
};
export default App;
