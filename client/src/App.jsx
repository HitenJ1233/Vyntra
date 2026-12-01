import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import Home from './pages/Home';
import Subscriptions from './pages/Subscriptions';
import Auth from './pages/Auth';
import UploadPage from './pages/Upload';
import Watch from './pages/Watch';
import Studio from './pages/Studio';
import Channel from './pages/Channel';
import AccountSettings from './pages/AccountSettings';
import Playlists from './pages/Playlists';
import PlaylistDetail from './pages/PlaylistDetail';
import History from './pages/History';
import { AuthProvider } from './context/AuthContext';
import './styles.css';
import './glass-theme.css';

function AppContent() {
  const [search, setSearch] = useState('');

  return (
    <Layout search={search} setSearch={setSearch}>
      <Routes>
        <Route path="/" element={<Home search={search} setSearch={setSearch} mode="home" />} />
        <Route path="/trending" element={<Home search={search} setSearch={setSearch} mode="trending" />} />
        <Route path="/subscriptions" element={<Subscriptions search={search} />} />
        <Route path="/channel/:channelId" element={<Channel />} />
        <Route path="/login" element={<Auth mode="login" />} />
        <Route path="/signup" element={<Auth mode="signup" />} />
        <Route
          path="/upload"
          element={
            <ProtectedRoute>
              <UploadPage />
            </ProtectedRoute>
          }
        />
        <Route path="/watch/:id" element={<Watch />} />
        <Route
          path="/studio"
          element={
            <ProtectedRoute>
              <Studio />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <AccountSettings />
            </ProtectedRoute>
          }
        />
        <Route
          path="/playlists"
          element={
            <ProtectedRoute>
              <Playlists />
            </ProtectedRoute>
          }
        />
        <Route
          path="/playlists/:playlistId"
          element={
            <ProtectedRoute>
              <PlaylistDetail />
            </ProtectedRoute>
          }
        />
        <Route
          path="/history"
          element={
            <ProtectedRoute>
              <History search={search} />
            </ProtectedRoute>
          }
        />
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
