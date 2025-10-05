import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { Navigate, useLocation } from "react-router-dom";
import { useAuthStore, hasAnyRole } from "../store/authStore";
import FullNamePrompt from "./FullNamePrompt";
const ProtectedRoute = ({ children, requiredRoles = [] }) => {
    const location = useLocation();
    const { user, token } = useAuthStore();
    if (!token || !user) {
        return _jsx(Navigate, { to: "/", state: { from: location }, replace: true });
    }
    if (requiredRoles.length > 0 && !hasAnyRole(user.role, requiredRoles)) {
        return _jsx(Navigate, { to: "/", replace: true });
    }
    return (_jsxs(_Fragment, { children: [_jsx(FullNamePrompt, {}), children] }));
};
export default ProtectedRoute;
