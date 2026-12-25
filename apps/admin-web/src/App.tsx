import React from 'react';
import { Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { Overview } from './components/Overview/Overview';
import { UserManagement } from './components/UserManagement/UserManagement';
import { Drivers } from './components/Drivers/Drivers';
import { Verification } from './components/Verification/Verification';
import { Shipments } from './components/Shipments/Shipments';
import { Finance } from './components/Finance/Finance';
import { Disputes } from './components/Disputes/Disputes';
import { Settings } from './components/Settings/Settings';
import { Pricing } from './components/Pricing/Pricing';
import { Login } from './pages/Login';
import { ProtectedRoute } from './components/common/ProtectedRoute';
import { AppLayout } from './components/Layout/AppLayout';
import { WebSocketProvider } from './context/WebSocketContext';

const DashboardLayout: React.FC = () => {
  return (
    <WebSocketProvider>
      <AppLayout>
        <Outlet />
      </AppLayout>
    </WebSocketProvider>
  );
};

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<DashboardLayout />}>
          <Route path="/" element={<Overview />} />
          <Route path="/users" element={<UserManagement />} />
          <Route path="/drivers" element={<Drivers />} />
          <Route path="/verification" element={<Verification />} />
          <Route path="/shipments" element={<Shipments />} />
          <Route path="/finance" element={<Finance />} />
          <Route path="/disputes" element={<Disputes />} />
          <Route path="/settings" element={<Settings />} />
        <Route path="/pricing" element={<Pricing />} />
          <Route path="/analytics" element={<Overview />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
