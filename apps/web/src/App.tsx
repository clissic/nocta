import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { AppLayout } from "./components/AppLayout";
import { AdminLayout } from "./components/admin/AdminLayout";
import { RequireVenueLocation } from "./components/RequireVenueLocation";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { VerifyEmailPage } from "./pages/VerifyEmailPage";
import { AuthCallbackPage } from "./pages/AuthCallbackPage";
import { OnboardingPage } from "./pages/OnboardingPage";
import { VenuesPage } from "./pages/VenuesPage";
import { VenueDetailPage } from "./pages/VenueDetailPage";
import { DiscoverPage } from "./pages/DiscoverPage";
import { LikesPage } from "./pages/LikesPage";
import { MatchesPage } from "./pages/MatchesPage";
import { ChatPage } from "./pages/ChatPage";
import { ProfilePage } from "./pages/ProfilePage";
import { VenueRequestPage } from "./pages/VenueRequestPage";
import { VenueManagePage } from "./pages/VenueManagePage";
import { VenueEditPage } from "./pages/VenueEditPage";
import { MyPromosPage } from "./pages/MyPromosPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { AdminOverviewPage } from "./pages/admin/AdminOverviewPage";
import { AdminRequestsPage } from "./pages/admin/AdminRequestsPage";
import { AdminVenuesPage } from "./pages/admin/AdminVenuesPage";
import { AdminVenueCreatePage } from "./pages/admin/AdminVenueCreatePage";
import { AdminContentPage } from "./pages/admin/AdminContentPage";
import { AdminUsersPage } from "./pages/admin/AdminUsersPage";
import { AdminReportsPage } from "./pages/admin/AdminReportsPage";
import { AdminVerificationsPage } from "./pages/admin/AdminVerificationsPage";
import { AdminNotableBadgesPage } from "./pages/admin/AdminNotableBadgesPage";
import { AdminCitiesPage } from "./pages/admin/AdminCitiesPage";
import { AdminTransactionsPage } from "./pages/admin/AdminTransactionsPage";
import { AdminAuditPage } from "./pages/admin/AdminAuditPage";
import { AdminVenueRequestPage } from "./pages/AdminVenueRequestPage";
import { PremiumPage } from "./pages/PremiumPage";
import { NoctaLoading } from "./components/NoctaLoading";
import { UserReportPage } from "./pages/UserReportPage";
import { ReportResolutionPage } from "./pages/ReportResolutionPage";
import { BlockedUsersPage } from "./pages/BlockedUsersPage";
import { MyReportsPage } from "./pages/MyReportsPage";
import { TermsPage } from "./pages/TermsPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { HumanCheckPage } from "./pages/HumanCheckPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { AdPage } from "./pages/AdPage";
import { PendingDeletionScreen } from "./components/PendingDeletionScreen";

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="app-shell">
        <div className="app-frame">
          <NoctaLoading />
        </div>
      </div>
    );
  }
  if (!user) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  if (user.deletionRequestedAt) {
    return <PendingDeletionScreen />;
  }
  return children;
}

function RequireVerified({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user && !user.emailVerified) {
    return <Navigate to="/verify-email" replace />;
  }
  return children;
}

function RequireProfile({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user && !user.profileComplete) {
    return <Navigate to="/onboarding" replace />;
  }
  return children;
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (!user || user.role !== "admin") return <Navigate to="/venues" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/auth/check" element={<HumanCheckPage />} />
      <Route path="/auth/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/terminos" element={<TermsPage />} />

      <Route
        path="/onboarding"
        element={
          <Protected>
            <RequireVerified>
              <OnboardingPage />
            </RequireVerified>
          </Protected>
        }
      />

      <Route
        element={
          <Protected>
            <RequireVerified>
              <RequireProfile>
                <AppLayout />
              </RequireProfile>
            </RequireVerified>
          </Protected>
        }
      >
        <Route
          path="venues"
          element={
            <RequireVenueLocation>
              <Outlet />
            </RequireVenueLocation>
          }
        >
          <Route index element={<VenuesPage />} />
          <Route path=":id/manage" element={<VenueManagePage />} />
          <Route path=":id/edit" element={<VenueEditPage />} />
          <Route path=":id" element={<VenueDetailPage />} />
        </Route>
        <Route path="likes" element={<LikesPage />} />
        <Route path="muro" element={<Navigate to="/venues" replace />} />
        <Route path="discover" element={<DiscoverPage />} />
        <Route path="ads/:id" element={<AdPage />} />
        <Route path="report/:userId" element={<UserReportPage />} />
        <Route path="reports/:reportId" element={<ReportResolutionPage />} />
        <Route path="matches" element={<MatchesPage />} />
        <Route path="matches/:id" element={<ChatPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="profile">
          <Route index element={<ProfilePage />} />
          <Route path="blocked" element={<BlockedUsersPage />} />
          <Route path="reports" element={<MyReportsPage />} />
        </Route>
        <Route path="premium" element={<PremiumPage />} />
        <Route path="profile/promos" element={<MyPromosPage />} />
        <Route path="profile/venue-request" element={<VenueRequestPage />} />
        <Route
          path="admin"
          element={
            <RequireAdmin>
              <AdminLayout />
            </RequireAdmin>
          }
        >
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="overview" element={<AdminOverviewPage />} />
          <Route path="requests" element={<AdminRequestsPage />} />
          <Route path="venues" element={<AdminVenuesPage />} />
          <Route path="venues/new" element={<AdminVenueCreatePage />} />
          <Route path="content" element={<AdminContentPage />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="reports" element={<AdminReportsPage />} />
          <Route path="verifications" element={<AdminVerificationsPage />} />
          <Route path="notable-badges" element={<AdminNotableBadgesPage />} />
          <Route path="cities" element={<AdminCitiesPage />} />
          <Route path="transactions" element={<AdminTransactionsPage />} />
          <Route path="audit" element={<AdminAuditPage />} />
          <Route path="venue-requests/:id" element={<AdminVenueRequestPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/venues" replace />} />
    </Routes>
  );
}
