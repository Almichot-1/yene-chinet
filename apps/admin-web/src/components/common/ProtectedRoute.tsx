import React, { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';

export const ProtectedRoute: React.FC = () => {
  const { isAuthenticated, initialize } = useAuthStore();
  const location = useLocation();

  useEffect(() => {
    initialize();
  }, [initialize]);
  
  if (!isAuthenticated && !localStorage.getItem('admin_access_token')) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
};
