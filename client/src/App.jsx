import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './pages/Home';
import Subscriptions from './pages/Subscriptions';
import Auth from './pages/Auth';
import UploadPage from './pages/Upload';
import Watch from './pages/Watch';
import Studio from './pages/Studio';
import { AuthProvider } from './context/AuthContext';
import './styles.css';

function AppContent() {
  const [search, setSearch] = useState('');

  return (
    <Layout search={search} setSearch={setSearch}>
      <Routes>
        <Route path="/" element={<Home search={search} setSearch={setSearch} mode="home" />} />
        <Route path="/trending" element={<Home search={search} setSearch={setSearch} mode="trending" />} />
        <Route path="/subscriptions" element={<Subscriptions search={search} />} />
        <Route path="/login" element={<Auth mode="login" />} />
        <Route path="/signup" element={<Auth mode="signup" />} />
        <Route path="/upload" element={<UploadPage />} />
        <Route path="/watch/:id" element={<Watch />} />
        <Route path="/studio" element={<Studio />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </BrowserRouter>
  );
}
