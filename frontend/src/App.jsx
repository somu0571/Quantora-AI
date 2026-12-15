import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/AuthContext';
import HomePage from './pages/HomePage';
import AuthPage from './pages/AuthPage';
import TradingPage from './pages/TradingPage';
import AiLabPage from './pages/AiLabPage';
import PortfolioPage from './pages/PortfolioPage';
import './index.css';

function Protected({ children }) {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="page-loading">Loading Quantora AI…</div>;
  if (!isAuthenticated) return <Navigate to="/auth" replace state={{ from: location.pathname }} />;
  return children;
}

function UnauthorizedRedirect() {
  const { logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const handleUnauthorized = () => {
      logout();
      navigate('/auth', { replace: true });
    };
    window.addEventListener('quantora:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('quantora:unauthorized', handleUnauthorized);
  }, [logout, navigate]);

  return null;
}

export default function App() {
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
  return (
    <GoogleOAuthProvider clientId={googleClientId || 'not-configured'}>
      <BrowserRouter>
        <AuthProvider>
          <UnauthorizedRedirect />
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/terminal" element={<Protected><TradingPage /></Protected>} />
            <Route path="/ai-lab" element={<Protected><AiLabPage /></Protected>} />
            <Route path="/portfolio" element={<Protected><PortfolioPage /></Protected>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </GoogleOAuthProvider>
  );
}
