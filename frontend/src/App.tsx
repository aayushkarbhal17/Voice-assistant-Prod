import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from './components/DashboardLayout';
import { CustomerCallPage } from './pages/CustomerCallPage';
import { DashboardOverviewPage } from './pages/DashboardOverviewPage';
import { CallHistoryPage } from './pages/CallHistoryPage';
import { CallDetailPage } from './pages/CallDetailPage';
import { OrdersPage } from './pages/OrdersPage';
import { VoiceSettingsPage } from './pages/VoiceSettingsPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<CustomerCallPage />} />

        <Route path="/dashboard" element={<DashboardLayout />}>
          <Route index element={<DashboardOverviewPage />} />
          <Route path="calls" element={<CallHistoryPage />} />
          <Route path="calls/:callId" element={<CallDetailPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="settings" element={<VoiceSettingsPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
