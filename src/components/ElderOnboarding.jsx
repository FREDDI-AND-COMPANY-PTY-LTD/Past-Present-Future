import React, { useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Loader2, MapPin, Sparkles, Users, Map as MapIcon, ImagePlus, BookOpen, Shield, ListChecks, ArrowRight } from 'lucide-react';
import DateSelectInput from '@/components/DateSelectInput';
import LocationAutocompleteInput from '@/components/LocationAutocompleteInput';
import LocationPicker from '@/components/LocationPicker';
import BranchNominationStep from '@/components/BranchNominationStep';

// Elder-led first-run onboarding. One warm persona walks a new person through
// setting up their own place in the family (collecting their details as it
// goes) and then gives a short, role-aware tour of what the app can do and how
// to talk to the Elder. The data-capture save is identical to the original
// OnboardingPage (claim an admin-created placeholder if one exists, else
// create), and an invited user is still routed to the branch nomination step.

function ElderLine({ children }) {
  return (
    <div className="flex items-start gap-3 mb-5">
      <div className="flex-shrink-0 w-10 h-10 rounded-full bg-[rgba(201,145,58,0.12)] border border-[#C9913A] flex items-center justify-center">
        <Sparkles size={20} className="text-gold" />
      </div>
      <p className="text-parchment text-[15px] leading-relaxed pt-1">{children}</p>
    </div>
  );
}

function TourCard({ icon: Icon, title, children }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex-shrink-0 w-10 h-10 rounded-lg bg-[rgba(201,145,58,0.1)] border border-[rgba(201,145,58,0.25)] flex items-center justify-center">
        <Icon size={20} className="text-gold" />
      </div>
      <div>
        <h3 className="font-display text-lg text-parchment mb-1">{title}</h3>
        <p className="text-sm text-parchment/70 leading-relaxed">{children}</p>
      </div>
    </div>
  );
}

export default function ElderOnboarding({ user, onCompleted }) {
  const firstName = user?.full_name ? user.full_name.split(' ')[0] : '';
  const isAdmin = user?.role === 'admin';

  const [phase, setPhase] = useState('intro'); // intro | name | birth | home | nomination | tour
  const [form, setForm] = useState({
    full_name: user?.full_name || [user?.given_names, user?.family_name].filter(Boolean).join(' ') || '',
    birth_date: '',
    birth_place: '',
    living: true,
    residence_place: user?.residence_place || '',
    residence_latitude: user?.residence_latitude || '',
    residence_longitude: user?.residence_longitude || '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [nominationInvite, setNominationInvite] = useState(null);
  const [myAncestorId, setMyAncestorId] = useState(null);
  const [tourIndex, setTourIndex] = useState(0);

  // Identical save to the original onboarding: claim a matching unclaimed
  // placeholder if one exists, otherwise create. Then route to nomination if
  // the user was invited to a branch, else start the tour.
  const handleSave = async () => {
    if (!form.full_name.trim()) { setError('Please tell me your name first.'); setPhase('name'); return; }
    setSaving(true);
    setError('');
    try {
      const normalizedName = form.full_name.trim();
      const all = await base44.entities.Ancestor.list().catch(() => []);
      const existing = (all || []).find(a =>
        !a.user_account_id && a.full_name && a.full_name.trim().toLowerCase() === normalizedName.toLowerCase()
      );
      let createdId;
      if (existing) {
        await base44.entities.Ancestor.update(existing.id, {
          user_account_id: user.id,
          birth_date: form.birth_date || existing.birth_date || null,
          birth_place: form.birth_place || existing.birth_place || null,
          living: form.living,
          residence_place: form.residence_place || null,
          residence_latitude: form.residence_latitude ? parseFloat(form.residence_latitude) : null,
          residence_longitude: form.residence_longitude ? parseFloat(form.residence_longitude) : null,
        });
        createdId = existing.id;
        if (existing.newsletter_opt_in) await base44.auth.updateMe({ newsletter_opt_in: true }).catch(() => {});
      } else {
        const created = await base44.entities.Ancestor.create({
          full_name: normalizedName,
          birth_date: form.birth_date || null,
          birth_place: form.birth_place || null,
          living: form.living,
          residence_place: form.residence_place || null,
          residence_latitude: form.residence_latitude ? parseFloat(form.residence_latitude) : null,
          residence_longitude: form.residence_longitude ? parseFloat(form.residence_longitude) : null,
          review_status: 'auto_approved',
          user_account_id: user.id,
          created_by_id: user.id,
          created_by_name: user?.full_name || null,
        });
        createdId = created?.id;
      }
      setMyAncestorId(createdId);
      try {
        const invites = await base44.entities.BranchInvite.filter({ invitee_email: user.email, status: 'pending' });
        const invite = (invites || [])[0];
        if (invite) { setNominationInvite(invite); setSaving(false); setPhase('nomination'); return; }
      } catch (e) {}
      setSaving(false);
      setPhase('tour');
    } catch (e) {
      setError(e.message || 'Something went wrong saving your details.');
      setSaving(false);
    }
  };

  // After nomination, go to the tour rather than straight into the app.
  if (phase === 'nomination' && nominationInvite) {
    return <BranchNominationStep user={user} myAncestorId={myAncestorId} invite={nominationInvite} onCompleted={() => setPhase('tour')} />;
  }

  const Shell = ({ children }) => (
    <div className="min-h-screen bg-charcoal flex items-center justify-center p-4">
      <div className="w-full max-w-lg">
        <div className="aged-card rounded-2xl p-6">{children}</div>
        <p className="text-center text-xs text-parchment/30 mt-4">Present, Past, Future — preserved for generations</p>
      </div>
    </div>
  );

  const NextBtn = ({ onClick, disabled, label = 'Continue' }) => (
    <button onClick={onClick} disabled={disabled}
      className="flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-gradient-to-r from-[#C9913A] to-[#E8C97A] text-charcoal text-sm font-semibold disabled:opacity-50 hover:opacity-90 transition-opacity">
      {saving ? <Loader2 size={15} className="animate-spin" /> : null}{label}<ArrowRight size={15} />
    </button>
  );

  if (phase === 'intro') {
    return (
      <Shell>
        <ElderLine>
          Hello{firstName ? `, ${firstName}` : ''} — I'm the Elder, keeper of this family's archive. Let me set up your place in the family, and then I'll show you around. It only takes a minute.
        </ElderLine>
        <div className="flex justify-end"><NextBtn onClick={() => setPhase('name')} label="Let's begin" /></div>
      </Shell>
    );
  }

  if (phase === 'name') {
    return (
      <Shell>
        <ElderLine>First, what's your full name — the name you'd like to be known by in the family?</ElderLine>
        <input
          value={form.full_name}
          onChange={(e) => setForm(f => ({ ...f, full_name: e.target.value }))}
          className="w-full bg-[#0D0B0A] border border-[rgba(201,145,58,0.2)] rounded-lg px-4 py-2.5 text-sm text-parchment focus:outline-none focus:border-[#C9913A] mb-2"
          placeholder="e.g. Giuseppe Freddi"
          autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter' && form.full_name.trim()) setPhase('birth'); }}
          data-testid="onboarding-full-name"
        />
        {error && <p className="text-xs text-red-400 mb-2">{error}</p>}
        <div className="flex justify-end"><NextBtn onClick={() => setPhase('birth')} disabled={!form.full_name.trim()} /></div>
      </Shell>
    );
  }

  if (phase === 'birth') {
    return (
      <Shell>
        <ElderLine>Lovely. When and where were you born? (You can skip either — it just helps place you on the timeline and map.)</ElderLine>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label className="text-xs text-parchment/50 mb-1 block">Birth date</label>
            <DateSelectInput value={form.birth_date} onChange={(v) => setForm(f => ({ ...f, birth_date: v }))} className="w-full" />
          </div>
          <div>
            <label className="text-xs text-parchment/50 mb-1 block">Birth place</label>
            <div className="flex gap-2">
              <LocationAutocompleteInput
                id="onboarding-birth-place" ariaLabel="Birth Place"
                value={form.birth_place}
                onChange={({ location_name }) => setForm(f => ({ ...f, birth_place: location_name }))}
                placeholder="e.g. Venice, Italy"
                className="flex-1 bg-[#0D0B0A] border border-[rgba(201,145,58,0.2)] rounded-lg px-3 py-2.5 text-sm text-parchment focus:outline-none focus:border-[#C9913A]"
              />
              <button type="button" onClick={() => setLocationPickerOpen(true)}
                className="flex items-center gap-1.5 px-3 rounded-lg bg-[rgba(201,145,58,0.1)] border border-[rgba(201,145,58,0.2)] text-amber-light text-sm font-medium hover:bg-[rgba(201,145,58,0.15)] transition-colors flex-shrink-0">
                <MapPin size={14} />
              </button>
            </div>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-parchment/60 cursor-pointer mb-3">
          <input type="checkbox" checked={form.living} onChange={(e) => setForm(f => ({ ...f, living: e.target.checked }))} className="accent-[#C9913A]" data-testid="onboarding-living" />
          I'm currently living
        </label>
        <div className="flex justify-between">
          <button onClick={() => setPhase('name')} className="text-sm text-parchment/50 hover:text-parchment">Back</button>
          <NextBtn onClick={() => setPhase('home')} />
        </div>
        <LocationPicker open={locationPickerOpen} onClose={() => setLocationPickerOpen(false)}
          onPick={({ location_name }) => setForm(f => ({ ...f, birth_place: location_name }))} initialLocation={form.birth_place} />
      </Shell>
    );
  }

  if (phase === 'home') {
    return (
      <Shell>
        <ElderLine>And where do you live now? Just the town — we never store street addresses. This places you on the family map.</ElderLine>
        <LocationAutocompleteInput
          id="onboarding-residence" ariaLabel="Where do you live"
          value={form.residence_place}
          onChange={({ location_name, latitude, longitude }) => setForm(f => ({ ...f, residence_place: location_name || '', residence_latitude: latitude || '', residence_longitude: longitude || '' }))}
          placeholder="e.g. Carlton, Victoria"
          types={['(cities)']}
          className="w-full bg-[#0D0B0A] border border-[rgba(201,145,58,0.2)] rounded-lg px-4 py-2.5 text-sm text-parchment focus:outline-none focus:border-[#C9913A] mb-2"
        />
        {error && <p className="text-xs text-red-400 mb-2">{error}</p>}
        <div className="flex justify-between">
          <button onClick={() => setPhase('birth')} className="text-sm text-parchment/50 hover:text-parchment">Back</button>
          <NextBtn onClick={handleSave} disabled={saving || !form.full_name.trim()} label="Save & show me around" />
        </div>
      </Shell>
    );
  }

  // ---- Role-aware feature tour ----
  const tour = [
    { icon: Users, title: 'Your family tree', body: 'This is everyone, connected across the generations. Tap any face to open their profile, photos and story.' },
    { icon: MapIcon, title: 'Timeline & map', body: 'See when and where your family lived — their lives across the years, and their journeys across the world.' },
    { icon: ImagePlus, title: 'Add a memory', body: 'Have an old photo, letter or certificate? Add it with the + button and tag who\'s in it — I\'ll help tidy and frame it.' },
    { icon: Sparkles, title: 'Just ask me', body: 'I\'m here on the profiles whenever you need. Tell me in plain words — "who is this?", "tell me about Nonna", "this is the same person as…" — and I\'ll do it, or show you exactly where to go.' },
    { icon: BookOpen, title: 'Stories & the quiz', body: 'Ask me for a story about any ancestor, or try the family quiz — a lovely way for the little ones to get to know everyone.' },
    ...(isAdmin ? [
      { icon: Shield, title: 'Keeping the records right', body: 'As an admin, just tell me to merge a duplicate, fix a detail or clear a flag — I\'ll propose it for your yes, and a merge can always be undone.' },
      { icon: ListChecks, title: 'The review queue', body: 'When family members suggest a change, it waits for you on the Review page to approve or set aside. Nothing changes the record until you say so.' },
    ] : []),
  ];

  const last = tourIndex >= tour.length - 1;
  const card = tour[tourIndex];
  return (
    <Shell>
      <ElderLine>{tourIndex === 0 ? `You're on the tree now${firstName ? `, ${firstName}` : ''}. Here's what you can do here — a quick look.` : 'And one more thing…'}</ElderLine>
      <div className="rounded-xl bg-[rgba(201,145,58,0.04)] border border-[rgba(201,145,58,0.15)] p-5 mb-5 min-h-[120px]">
        <TourCard icon={card.icon} title={card.title}>{card.body}</TourCard>
      </div>
      <div className="flex items-center justify-between">
        <div className="flex gap-1.5">
          {tour.map((_, i) => (
            <span key={i} className={`w-1.5 h-1.5 rounded-full ${i === tourIndex ? 'bg-gold' : 'bg-parchment/20'}`} />
          ))}
        </div>
        {last
          ? <NextBtn onClick={onCompleted} label="Enter the archive" />
          : <NextBtn onClick={() => setTourIndex(i => i + 1)} />}
      </div>
    </Shell>
  );
}
