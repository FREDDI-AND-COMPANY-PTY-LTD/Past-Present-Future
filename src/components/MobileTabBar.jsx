import React, { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Home, Users, Map, Clock, Upload } from 'lucide-react';

// Native-style bottom navigation for phones/tablets. The desktop sidebar keeps
// working untouched (this bar is hidden from lg up).
// Each tab remembers the deepest screen it was left on, so tapping it returns
// there; tapping the already-active tab pops back to that tab's root.
const TABS = [
  { key: 'home', label: 'Home', path: '/', icon: Home, match: (p) => p === '/' },
  { key: 'ancestors', label: 'Ancestors', path: '/ancestors', icon: Users, match: (p) => p.startsWith('/ancestors') || p.startsWith('/ancestor/') },
  { key: 'map', label: 'Map', path: '/map', icon: Map, match: (p) => p.startsWith('/map') },
  { key: 'timeline', label: 'Timeline', path: '/timeline', icon: Clock, match: (p) => p.startsWith('/timeline') },
  { key: 'upload', label: 'Upload', path: '/upload', icon: Upload, match: (p) => p.startsWith('/upload') },
];

export default function MobileTabBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const stacks = useRef({});
  const path = location.pathname;
  const activeTab = TABS.find((t) => t.match(path));

  useEffect(() => {
    if (activeTab) stacks.current[activeTab.key] = path;
  }, [path, activeTab?.key]);

  const go = (tab) => {
    const isActive = activeTab?.key === tab.key;
    if (isActive) {
      navigate(tab.path);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    navigate(stacks.current[tab.key] || tab.path);
  };

  return (
    <nav
      className="tab-bar lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-charcoal/95 backdrop-blur-md border-t border-[rgba(201,145,58,0.2)]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)', paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)' }}
      aria-label="Main navigation"
    >
      <div className="flex items-stretch">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab?.key === tab.key;
          const isUpload = tab.key === 'upload';
          return (
            <button
              key={tab.key}
              onClick={() => go(tab)}
              aria-label={tab.label}
              aria-current={isActive ? 'page' : undefined}
              className={`flex-1 flex flex-col items-center justify-center gap-1 py-2.5 min-h-[56px] transition-colors ${
                isUpload
                  ? 'text-charcoal'
                  : isActive
                    ? 'text-gold'
                    : 'text-parchment/50'
              }`}
            >
              {isUpload ? (
                <span className="w-9 h-9 -mt-4 rounded-full bg-gradient-to-br from-[#C9913A] to-[#E8C97A] flex items-center justify-center shadow-lg">
                  <Icon size={18} />
                </span>
              ) : (
                <Icon size={20} />
              )}
              <span className={`text-[10px] leading-none ${isUpload ? 'text-amber-light' : ''}`}>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}