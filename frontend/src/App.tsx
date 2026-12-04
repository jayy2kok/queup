import { BrowserRouter, Route, Routes } from 'react-router-dom';
import ShopDirectoryPage from '@/pages/ShopDirectoryPage';
import ShopPage from '@/pages/ShopPage';
import AppointmentBookingPage from '@/pages/AppointmentBookingPage';
import LoginPage from '@/pages/LoginPage';
import LiveTicketPage from '@/pages/LiveTicketPage';
import DashboardPage from '@/pages/DashboardPage';
import TvBoardPage from '@/pages/TvBoardPage';
import NotFoundPage from '@/pages/NotFoundPage';

/**
 * QueUp route shell.
 *
 * Customer PWA   — `/` directory, `/s/:slug`, `/s/:slug/book`, `/login`, `/t/:tokenId`
 * Business       — `/dashboard`
 * TV Display     — `/tv/:slug`
 */
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<ShopDirectoryPage />} />
        <Route path="/s/:slug" element={<ShopPage />} />
        <Route path="/s/:slug/book" element={<AppointmentBookingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/t/:tokenId" element={<LiveTicketPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/tv/:slug" element={<TvBoardPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}
