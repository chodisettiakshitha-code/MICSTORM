import React, { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import CyberBackground from './components/CyberBackground.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import { api } from './lib/api.js';
import { DEFAULT_EVENT_INFO } from './lib/config.js';
import AdminDashboardPage from './pages/AdminDashboardPage.jsx';
import AdminLoginPage from './pages/AdminLoginPage.jsx';
import ConfirmationPage from './pages/ConfirmationPage.jsx';
import HomePage from './pages/HomePage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import VerifyPage from './pages/VerifyPage.jsx';

export default function App() {
  const [config, setConfig] = useState({
    event: DEFAULT_EVENT_INFO,
    payment: {
      configured: false,
      provider: 'manual_upi',
      upiId: '',
      upiPayeeName: DEFAULT_EVENT_INFO.college,
      upiInstructions: '',
      paymentQrDataUrl: '',
    },
  });

  useEffect(() => {
    let active = true;
    api
      .getConfig()
      .then((res) => {
        if (active && res?.event) {
          setConfig({ event: res.event, payment: res.payment });
        }
      })
      .catch(() => {
        // Keep safe static defaults for public landing display if API is unreachable during preview
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="relative min-h-screen">
      <CyberBackground />
      <Routes>
        <Route path="/" element={<HomePage eventInfo={config.event} />} />
        <Route
          path="/register"
          element={<RegisterPage eventInfo={config.event} paymentConfig={config.payment} />}
        />
        <Route
          path="/confirmation"
          element={<ConfirmationPage eventInfo={config.event} />}
        />
        <Route path="/verify/:token" element={<VerifyPage eventInfo={config.event} />} />
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route
          path="/admin"
          element={
            <ProtectedRoute>
              {(admin) => <AdminDashboardPage admin={admin} eventInfo={config.event} />}
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}
