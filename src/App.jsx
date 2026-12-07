import React, { Suspense, lazy } from 'react';
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import ScrollToTop from './components/ScrollToTop';
import OnboardingGate from '@/components/OnboardingGate';
import WelcomeAuthPopup from '@/components/WelcomeAuthPopup';

// Route-level code splitting: each screen loads on first visit, so the phone
// build starts fast instead of pulling the whole archive into one bundle.
const Home = lazy(() => import('@/pages/Home'));
const Ancestors = lazy(() => import('@/pages/Ancestors'));
const Search = lazy(() => import('@/pages/Search'));
const AncestryChart = lazy(() => import('@/pages/AncestryChart'));
const AncestorProfile = lazy(() => import('@/pages/AncestorProfile'));
const AncestorTimeline = lazy(() => import('@/pages/AncestorTimeline'));
const MapPage = lazy(() => import('@/pages/MapPage'));
const TimelinePage = lazy(() => import('@/pages/TimelinePage'));
const FamilyTree = lazy(() => import('@/pages/FamilyTree'));
const UploadEvent = lazy(() => import('@/pages/UploadEvent'));
const AdminDashboard = lazy(() => import('@/pages/AdminDashboard'));
const BranchAdminDashboard = lazy(() => import('@/pages/BranchAdminDashboard'));
const Review = lazy(() => import('@/pages/Review'));
const ContentDetail = lazy(() => import('@/pages/ContentDetail'));
const Branches = lazy(() => import('@/pages/Branches'));
const ArchiveDataset = lazy(() => import('@/pages/ArchiveDataset'));
const Newsletters = lazy(() => import('@/pages/Newsletters'));
const NewsletterDetail = lazy(() => import('@/pages/NewsletterDetail'));
const Tasks = lazy(() => import('@/pages/Tasks'));
const CropReedit = lazy(() => import('@/pages/CropReedit'));
const ProposalDetail = lazy(() => import('@/pages/ProposalDetail'));
const Quiz = lazy(() => import('@/pages/Quiz'));
const Login = lazy(() => import('@/pages/Login'));
const Register = lazy(() => import('@/pages/Register'));
const ForgotPassword = lazy(() => import('@/pages/ForgotPassword'));
const ResetPassword = lazy(() => import('@/pages/ResetPassword'));
const GuestViewer = lazy(() => import('@/pages/GuestViewer'));

const RouteFallback = () => (
  <div className="flex items-center justify-center py-24">
    <div className="w-8 h-8 border-4 border-[rgba(201,145,58,0.2)] border-t-[#C9913A] rounded-full animate-spin"></div>
  </div>
);

const AuthenticatedApp = () => {
  const { user, isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();

  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[#0D0B0A]">
        <div className="w-8 h-8 border-4 border-[rgba(201,145,58,0.2)] border-t-[#C9913A] rounded-full animate-spin"></div>
      </div>
    );
  }

  if (authError?.type === 'user_not_registered') {
    return <UserNotRegisteredError />;
  }

  // The archive is fully private: anyone without an authenticated session sees
  // the welcome popup instead of any app content.
  const showAuthGate = !user;

  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        {/* Public auth routes — always accessible, even when the auth-required gate is active */}
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/trial/:token" element={<GuestViewer />} />

        {/* Gated application routes — behind the welcome popup (if not logged in) and the onboarding gate */}
        <Route element={showAuthGate ? <WelcomeAuthPopup /> : <OnboardingGate user={user} />}>
          <Route path="/" element={<Home />} />
          <Route path="/ancestors" element={<Ancestors />} />
          <Route path="/search" element={<Search />} />
          <Route path="/ancestor/:id" element={<AncestorProfile />} />
          <Route path="/ancestor/:id/timeline" element={<AncestorTimeline />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/timeline" element={<TimelinePage />} />
          <Route path="/family-tree" element={<FamilyTree />} />
          <Route path="/ancestry-chart" element={<AncestryChart />} />
          <Route path="/upload" element={<UploadEvent />} />
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/branch-admin" element={<BranchAdminDashboard />} />
          <Route path="/app/review" element={<Review />} />

          <Route path="/content/:id" element={<ContentDetail />} />
          <Route path="/branches" element={<Branches />} />
          <Route path="/archive-dataset" element={<ArchiveDataset />} />
          <Route path="/newsletters" element={<Newsletters />} />
          <Route path="/newsletter/:id" element={<NewsletterDetail />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/crop-reedit" element={<CropReedit />} />
          <Route path="/proposal/:id" element={<ProposalDetail />} />
          <Route path="/quiz" element={<Quiz />} />
        </Route>

        <Route path="*" element={<PageNotFound />} />
      </Routes>
    </Suspense>
  );
};

function App() {
  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <ScrollToTop />
          <AuthenticatedApp />
        </Router>
        <Toaster />
      </QueryClientProvider>
    </AuthProvider>
  )
}

export default App