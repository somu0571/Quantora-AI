import React from 'react';
import { AuthProvider } from './context/AuthContext';
import TradingPage from './pages/TradingPage';
import './index.css';

export default function App() {
  return (
    <AuthProvider>
      <main>
        <TradingPage />
      </main>
    </AuthProvider>
  );
}
