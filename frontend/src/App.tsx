import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from './components/DashboardLayout';
import { ManagerAuthGuard } from './components/ManagerAuthGuard';
import { ToastProvider } from './components/ToastProvider';
import { ManagerAuthProvider } from './context/ManagerAuthContext';
import { CustomerCallPage } from './pages/CustomerCallPage';
import { DashboardOverviewPage } from './pages/DashboardOverviewPage';
import { LiveAgentPage } from './pages/LiveAgentPage';
import { VoiceStudioPage } from './pages/VoiceStudioPage';
import { CallHistoryPage } from './pages/CallHistoryPage';
import { CallDetailPage } from './pages/CallDetailPage';
import { QualityReviewPage } from './pages/QualityReviewPage';
import { OrdersPage } from './pages/OrdersPage';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  return (
    <ToastProvider>
      <ManagerAuthProvider>
        <BrowserRouter>
        <Routes>
          <Route path="/" element={<CustomerCallPage />} />

          <Route
            path="/dashboard"
            element={
              <ManagerAuthGuard>
                <DashboardLayout />
              </ManagerAuthGuard>
            }
          >
            <Route index element={<DashboardOverviewPage />} />
            <Route path="live" element={<LiveAgentPage />} />
            <Route path="voice-studio" element={<VoiceStudioPage />} />
            <Route path="calls" element={<CallHistoryPage />} />
            <Route path="calls/:callId" element={<CallDetailPage />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="quality" element={<QualityReviewPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ManagerAuthProvider>
  </ToastProvider>
  );
}

export default App;
