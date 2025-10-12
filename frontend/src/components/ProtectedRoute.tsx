import { Navigate, useLocation } from "react-router-dom";
import { ReactNode } from "react";
import { useAuthStore, hasAnyRole } from "../store/authStore";
import FullNamePrompt from "./FullNamePrompt";
import { Role } from "../types";

interface ProtectedRouteProps {
  children: ReactNode;
  requiredRoles?: Role[];
}

const ProtectedRoute = ({ children, requiredRoles = [] }: ProtectedRouteProps) => {
  const location = useLocation();
  const { user, token } = useAuthStore();

  if (!token || !user) {
    return <Navigate to="/" state={{ from: location }} replace />;
  }

  if (requiredRoles.length > 0 && !hasAnyRole(user.role, requiredRoles)) {
    return <Navigate to="/" replace />;
  }

  if (user.mustChangePassword && location.pathname !== "/change-password") {
    return <Navigate to="/change-password" state={{ from: location }} replace />;
  }

  return (
    <>
      <FullNamePrompt />
      {children}
    </>
  );
};

export default ProtectedRoute;
