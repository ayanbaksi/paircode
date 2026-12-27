import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import '@fontsource/bricolage-grotesque/400.css';
import '@fontsource/bricolage-grotesque/500.css';
import '@fontsource/bricolage-grotesque/600.css';
import '@fontsource/bricolage-grotesque/700.css';
import '@fontsource/bricolage-grotesque/800.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import './styles.css';
import './features.css';
import Guide from './components/Guide.jsx';
import Home from './pages/Home.jsx';
import NotFound from './pages/NotFound.jsx';

const Room = lazy(() => import('./pages/Room.jsx'));
const Report = lazy(() => import('./pages/Report.jsx'));
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Demo = lazy(() => import('./pages/Demo.jsx'));

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={<div className="screen" />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/r/:id" element={<Room />} />
          <Route path="/r/:id/report" element={<Report />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/demo" element={<Demo />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      <Guide />
    </BrowserRouter>
  </StrictMode>,
);
