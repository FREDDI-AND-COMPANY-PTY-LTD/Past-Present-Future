import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Home, Users, Map, Clock, Network, GitBranch, Upload, Shield, Menu, X, Sparkles, Database, AlertCircle, Newspaper, CheckSquare, UserPlus, Share2, Brain, Crop, ClipboardCheck, Trash2, Search, PieChart } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import ReportProblemDialog from '@/components/ReportProblemDialog';
import InviteUserDialog from '@/components/InviteUserDialog';
import ShareTrialDialog from '@/components/ShareTrialDialog';
import NewsletterOptIn from '@/components/NewsletterOptIn';
import NotificationPopup from '@/components/NotificationPopup';
import BranchUpgradeForm from '@/components/BranchUpgradeForm';
import BranchTransferInvitation from '@/components/BranchTransferInvitation';
import LogoutButton from '@/components/LogoutButton';
import UploadAssistant from '@/components/UploadAssistant';
import PageHero from '@/components/PageHero';
import TaskNotificationBadge from '@/components/TaskNotificationBadge';
import InstallAppButton from '@/components/InstallAppButton';
import MobileTabBar from '@/components/MobileTabBar';
import DeleteAccountDialog from '@/components/DeleteAccountDialog';
import { useBranchRoot } from '@/hooks/useBranchRoot';
import { usePendingTasksCount } from '@/hooks/usePendingTasksCount';
import { useBranchAdminPendingCount } from '@/hooks/useBranchAdminPendingCount';

const navItems = [
  { label: 'Home', path: '/', icon: Home },
  { label: 'Search', path: '/search', icon: Search },
  { label: 'Ancestors', path: '/ancestors', icon: Users },
  { label: 'Map', path: '/map', icon: Map },
  { label: 'Timeline', path: '/timeline', icon: Clock },
  { label: 'Family Tree', path: '/family-tree', icon: Network },
  { label: 'Ancestry Chart', path: '/ancestry-chart', icon: PieChart },
  { label: 'Branches', path: '/branches', icon: GitBranch },
  { label: 'Upload Event', path: '/upload', icon: Upload },
  { label: 'Dataset', path: '/archive-dataset', icon: Database },
  { label: 'Chronicle', path: '/newsletters', icon: Newspaper },
  { label: 'Trivia', path: '/quiz', icon: Brain },
];

export default function Layout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [shareTrialOpen, setShareTrialOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [user, setUser] = useState(null);
  const [adminBranches, setAdminBranches] = useState([]);
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const { rootAncestorId, rootAncestor } = useBranchRoot();
  const pendingTasks = usePendingTasksCount();
  const adminPending = useBranchAdminPendingCount();
  const branchRootPath = rootAncestorId ? `/ancestor/${rootAncestorId}` : '/';
  // Capitalise the surname in the title (birth-certificate format)
  const sidebarTitle = (() => {
    const name = rootAncestor?.full_name || user?.full_name || 'Jason Lewis FREDDI';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return [...parts.slice(0, -1), parts[parts.length - 1].toUpperCase()].join(' ');
    }
    return name.toUpperCase();
  })();

  useEffect(() => {
    base44.auth.me().then(setUser).catch(() => {});
    base44.entities.Branch.list().then(setAdminBranches).catch(() => {});
  }, []);

  const isBranchAdmin = (adminBranches || []).some(b => b.admin_user_id && user && b.admin_user_id === user.id);

  const isAdmin = user?.role === 'admin';

  // One review surface: reviewers land in the unified queue, everyone else keeps
  // the lightweight task feed that escalates into that queue.
  const isReviewer = isAdmin || isBranchAdmin;
  const navItemsWithAdmin = [
    ...navItems,
    isReviewer
      ? { label: 'Review', path: '/app/review', icon: ClipboardCheck }
      : { label: 'My Tasks', path: '/tasks', icon: CheckSquare },
    { label: 'Branch Admin', path: '/branch-admin', icon: Shield },
    ...(isAdmin ? [{ label: 'Global Admin', path: '/admin', icon: Shield }] : []),
    ...(isReviewer ? [{ label: 'Crop Re-edit', path: '/crop-reedit', icon: Crop }] : []),
  ];

  return (
    <div className="min-h-screen bg-charcoal flex flex-col lg:flex-row">
      {/* Top bar - mobile */}
      <div
        className="lg:hidden fixed top-0 left-0 right-0 z-50 bg-charcoal/95 backdrop-blur-md border-b border-[rgba(201,145,58,0.15)] px-4 flex items-center justify-between"
        style={{ height: 'calc(4rem + env(safe-area-inset-top))', paddingTop: 'env(safe-area-inset-top)', paddingLeft: 'calc(1rem + env(safe-area-inset-left))', paddingRight: 'calc(1rem + env(safe-area-inset-right))' }}
      >
        <Link to={branchRootPath} className="relative font-display text-lg text-gold tracking-wide">
          {sidebarTitle}
          <TaskNotificationBadge count={pendingTasks} to={isReviewer ? '/app/review' : '/tasks'} />
        </Link>
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label={sidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="text-parchment p-2"
        >
          {sidebarOpen ? <X size={24} /> : <Menu size={24} />}
        </button>
      </div>

      {/* Sidebar */}
      <aside className={`
        fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-charcoal border-r border-[rgba(201,145,58,0.15)]
        flex flex-col transition-transform duration-300
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        <div className="p-6 border-b border-[rgba(201,145,58,0.15)]">
          <Link to={branchRootPath} onClick={() => setSidebarOpen(false)} className="relative block">
            <h1 className="font-display text-xl text-gold tracking-wide leading-tight">{sidebarTitle}</h1>
            <p className="font-display text-xs text-amber-light/70 tracking-widest uppercase mt-1">Present, Past, Future</p>
            <TaskNotificationBadge count={pendingTasks} to={isReviewer ? '/app/review' : '/tasks'} />
          </Link>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {navItemsWithAdmin.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            const isFeatured = item.path === '/upload';
            if (isFeatured) {
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setSidebarOpen(false)}
                  className={`
                    flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200
                    bg-gradient-to-r from-[#C9913A] to-[#E8C97A] text-charcoal font-semibold border border-transparent
                    ${isActive ? 'ring-2 ring-[#E8C97A] ring-offset-2 ring-offset-[#0D0B0A]' : 'hover:opacity-90'}
                  `}
                >
                  <Icon size={18} />
                  <span className="text-sm">{item.label}</span>
                </Link>
              );
            }
            const isAdminLink = item.path === '/branch-admin';
            const adminBadge = isAdminLink && adminPending.count > 0 ? adminPending.count : null;
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={() => setSidebarOpen(false)}
                className={`
                  flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200
                  ${isActive
                    ? 'bg-[rgba(201,145,58,0.12)] text-gold border border-[rgba(201,145,58,0.25)]'
                    : isAdminLink && adminBadge
                      ? 'bg-[rgba(201,145,58,0.08)] text-amber-light border border-[rgba(201,145,58,0.25)] hover:bg-[rgba(201,145,58,0.12)]'
                      : 'text-parchment/60 hover:text-parchment hover:bg-[rgba(201,145,58,0.06)] border border-transparent'
                  }
                `}
              >
                <Icon size={18} />
                <span className="text-sm font-medium">{item.label}</span>
                {adminBadge && (
                  <span className="ml-auto flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#8B6914] text-amber-light text-[10px] font-bold leading-none">
                    {adminBadge}
                  </span>
                )}
              </Link>
            );
          })}

          {isAdmin && (
            <button
              onClick={() => { setSidebarOpen(false); setInviteOpen(true); }}
              className="flex items-center gap-3 px-4 py-3 mt-2 rounded-lg bg-[rgba(201,145,58,0.08)] border border-[rgba(201,145,58,0.25)] text-amber-light text-sm font-medium hover:bg-[rgba(201,145,58,0.15)] transition-colors w-full"
            >
              <UserPlus size={18} />
              Invite New User
            </button>
          )}

          {isAdmin && (
            <button
              onClick={() => { setSidebarOpen(false); setShareTrialOpen(true); }}
              className="flex items-center gap-3 px-4 py-3 rounded-lg bg-[rgba(201,145,58,0.08)] border border-[rgba(201,145,58,0.25)] text-amber-light text-sm font-medium hover:bg-[rgba(201,145,58,0.15)] transition-colors w-full"
            >
              <Share2 size={18} />
              Share 14-Day Trial
            </button>
          )}
        </nav>

        <div className="p-4 border-t border-[rgba(201,145,58,0.15)]">
          {user ? (
            <>
              <div className="mb-3 px-4 py-2 text-xs text-parchment/50">
                Signed in as<br />
                <span className="text-amber-light">{user.full_name || user.email}</span>
              </div>
              <div className="mb-3">
                <NewsletterOptIn user={user} onUpdate={setUser} />
              </div>
              <div className="mb-3">
                <BranchUpgradeForm user={user} onUpdate={setUser} />
              </div>
              <LogoutButton user={user} />
              <button
                onClick={() => { setSidebarOpen(false); setDeleteAccountOpen(true); }}
                className="mt-2 w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-red-900/25 text-parchment/40 text-xs hover:text-red-400 hover:border-red-900/40 transition-colors"
              >
                <Trash2 size={12} />
                Delete my account
              </button>
            </>
          ) : (
            <div className="space-y-2">
              <button
                onClick={() => { setSidebarOpen(false); base44.auth.redirectToLogin(window.location.href); }}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-[rgba(201,145,58,0.3)] text-amber-light text-sm font-semibold hover:bg-[rgba(201,145,58,0.08)] transition-colors w-full"
              >
                Login
              </button>
              <button
                onClick={() => { setSidebarOpen(false); base44.auth.redirectToLogin(window.location.href); }}
                className="flash-pulse flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-gradient-to-r from-[#C9913A] to-[#E8C97A] text-charcoal font-semibold text-sm hover:opacity-90 transition-opacity text-center leading-tight w-full"
              >
                <Sparkles size={16} />
                Become Your Own Ancestor
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Overlay for mobile */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 bg-black/60 z-30" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Main content */}
      <div className="flex-1 pt-[calc(4rem+env(safe-area-inset-top))] lg:pt-0">
        {user && <NotificationPopup />}
        {user && <BranchTransferInvitation branches={adminBranches} user={user} onResponded={() => base44.entities.Branch.list().then(setAdminBranches).catch(() => {})} />}
        <main className="min-h-screen pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0">
          {location.pathname !== '/' && <PageHero />}
          {/* Direction-aware push/pop: forward navigation slides in from the right,
              going back slides in from the left. The transform is dropped once the
              animation ends so fixed dialogs stay anchored to the viewport. */}
          <div
            key={location.pathname}
            className={`page-slide ${navigationType === 'POP' ? 'page-slide-pop' : 'page-slide-push'}`}
          >
            {children}
          </div>
        </main>

        {/* Footer */}
        <footer className="border-t border-[rgba(201,145,58,0.15)] px-6 lg:px-12 py-8 mt-auto">
          <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
            <div>
              <p className="font-display text-lg text-gold">Jason Lewis FREDDI, Present, Past, Future</p>
              <p className="text-xs text-parchment/40 mt-1">A private family history — preserved for generations</p>
            </div>
            <div className="flex items-center gap-3">
              <InstallAppButton />
              <ReportProblemDialog>
                <button className="flex items-center gap-2 px-4 py-2 rounded-lg border border-[rgba(201,145,58,0.2)] text-parchment/60 text-sm hover:text-amber-light hover:border-[rgba(201,145,58,0.4)] transition-colors">
                  <AlertCircle size={14} />
                  Contact Admin
                </button>
              </ReportProblemDialog>
            </div>
          </div>
        </footer>
      </div>

      <UploadAssistant rootAncestor={rootAncestor} />

      <InviteUserDialog open={inviteOpen} onClose={() => setInviteOpen(false)} user={user} />
      <ShareTrialDialog open={shareTrialOpen} onClose={() => setShareTrialOpen(false)} user={user} />
      <DeleteAccountDialog open={deleteAccountOpen} onClose={() => setDeleteAccountOpen(false)} user={user} />
      <MobileTabBar />
    </div>
  );
}