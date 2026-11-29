import { useEffect, useMemo, useRef, useState } from "react";

const navigation = [
  { id: "overview", label: "Overview", icon: "grid" },
  { id: "plans", label: "Project plans", icon: "route" },
  { id: "tools", label: "My tools", icon: "tools" },
  { id: "settings", label: "Settings", icon: "settings" },
];

const toolRoles = ["frontend", "backend", "design", "research", "testing", "documentation"];

function Icon({ name, size = 17 }) {
  const paths = {
    grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
    route: <><circle cx="6" cy="5" r="2" /><circle cx="18" cy="19" r="2" /><path d="M8 5h4a4 4 0 0 1 4 4v6a4 4 0 0 0 4 4" /><path d="M6 7v11" /></>,
    tools: <><path d="M14.7 6.3a4 4 0 0 0-5.3 5.3L4 17l3 3 5.4-5.4a4 4 0 0 0 5.3-5.3L15 12l-3-3 2.7-2.7Z" /><path d="m5 5 2 2" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.1 1.9-2 3.4-2.2-.5a8 8 0 0 1-1.6.9l-.7 2.2h-4l-.7-2.2a8 8 0 0 1-1.6-.9l-2.2.5-2-3.4 1.1-1.9a8 8 0 0 1 0-1.9l-1.1-1.9 2-3.4 2.2.5a8 8 0 0 1 1.6-.9l.7-2.2h4l.7 2.2a8 8 0 0 1 1.6.9l2.2-.5 2 3.4-1.1 1.9a8 8 0 0 1-.1 1.8Z" /></>,
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    spark: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 1.1 2.4L22 17l-1.9.7L19 20l-1.1-2.3L16 17l1.9-.6L19 14Z" /></>,
    trash: <><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="m6 7 1 13h10l1-13M9 7V4h6v3" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function App() {
  const accountEpoch = useRef(0);
  const [activeView, setActiveView] = useState("overview");
  const [theme, setTheme] = useState(() => localStorage.getItem("nexroute-theme") === "light" ? "light" : "dark");
  const [fontScale, setFontScale] = useState(() => {
    const saved = Number(localStorage.getItem("nexroute-font-scale"));
    return [0.9, 1, 1.1, 1.2].includes(saved) ? saved : 1;
  });
  const [account, setAccount] = useState(null);
  const [accountLoading, setAccountLoading] = useState(true);
  const [authMode, setAuthMode] = useState("signin");
  const [authEmail, setAuthEmail] = useState("");
  const [authName, setAuthName] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  const [plans, setPlans] = useState([]);
  const [toolCatalog, setToolCatalog] = useState([]);
  const [toolProfiles, setToolProfiles] = useState([]);
  const [toolError, setToolError] = useState("");
  const [toolSaving, setToolSaving] = useState("");
  const [idea, setIdea] = useState("");
  const [daysAvailable, setDaysAvailable] = useState(5);
  const [selectedId, setSelectedId] = useState(null);
  const [initializing, setInitializing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [settings, setSettings] = useState({ detailLevel: "balanced", planningMode: "balanced" });
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState("");

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.id === selectedId) ?? plans[0] ?? null,
    [plans, selectedId],
  );
  const selectedTaskCount = selectedPlan?.aiPlan.tasks.length ?? 0;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("nexroute-theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.style.zoom = String(fontScale);
    localStorage.setItem("nexroute-font-scale", String(fontScale));
  }, [fontScale]);

  useEffect(() => {
    let active = true;
    if (!window.nexroute) {
      setAuthError("Open NexRoute Desktop to sign in to your account.");
      setAccountLoading(false);
      return () => { active = false; };
    }
    window.nexroute.getAccount()
      .then(async (currentAccount) => {
        if (!active) return;
        if (currentAccount) {
          setAccount(currentAccount);
          await loadWorkspace();
        }
      })
      .catch((requestError) => {
        if (active) setAuthError(requestError.message ?? "Could not reach the NexRoute account service.");
      })
      .finally(() => {
        if (active) setAccountLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function loadWorkspace() {
    const epoch = accountEpoch.current;
    setInitializing(true);
    setError("");
    try {
      const [saved, catalog, profiles, preferences] = await Promise.all([
        window.nexroute.getPlans(),
        window.nexroute.getToolCatalog(),
        window.nexroute.getToolProfiles(),
        window.nexroute.getSettings(),
      ]);
      if (epoch !== accountEpoch.current) return;
      setPlans(saved.plans);
      setSelectedId((current) => current && saved.plans.some((plan) => plan.id === current)
        ? current
        : saved.plans[0]?.id ?? null);
      setToolCatalog(catalog.tools);
      setToolProfiles(profiles.profiles);
      setSettings(preferences);
    } catch (requestError) {
      if (epoch === accountEpoch.current) {
        setError(requestError.message ?? "Could not load your NexRoute workspace.");
      }
    } finally {
      if (epoch === accountEpoch.current) setInitializing(false);
    }
  }

  function clearAccountState() {
    setPlans([]);
    setToolCatalog([]);
    setToolProfiles([]);
    setToolError("");
    setToolSaving("");
    setSelectedId(null);
    setSettings({ detailLevel: "balanced", planningMode: "balanced" });
    setSettingsMessage("");
    setSettingsSaving(false);
    setError("");
    setInitializing(false);
    setLoading(false);
  }

  async function authenticate(event) {
    event.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      const credentials = {
        email: authEmail,
        password: authPassword,
        ...(authMode === "signup" ? { displayName: authName } : {}),
      };
      const signedIn = authMode === "signup"
        ? await window.nexroute.signUp(credentials)
        : await window.nexroute.signIn(credentials);
      const epoch = ++accountEpoch.current;
      clearAccountState();
      setAccount(signedIn);
      setAuthPassword("");
      await loadWorkspace(epoch);
    } catch (requestError) {
      setAuthError(requestError.message ?? "Could not authenticate with NexRoute.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function signOut() {
    ++accountEpoch.current;
    setAccount(null);
    setAccountLoading(true);
    clearAccountState();
    setAuthPassword("");
    setAuthError("");
    try {
      await window.nexroute.signOut();
    } catch (requestError) {
      setAuthError(requestError.message ?? "Could not sign out.");
    } finally {
      setAccountLoading(false);
      setActiveView("overview");
    }
  }

  async function deleteAccount(password) {
    const epoch = accountEpoch.current;
    setSettingsSaving(true);
    setSettingsMessage("");
    try {
      await window.nexroute.deleteAccount(password);
      if (epoch !== accountEpoch.current) return;
      ++accountEpoch.current;
      setAccount(null);
      clearAccountState();
      setAuthError("");
    } catch (requestError) {
      if (epoch === accountEpoch.current) {
        setSettingsMessage(requestError.message ?? "Could not delete the account.");
      }
    } finally {
      if (epoch === accountEpoch.current) setSettingsSaving(false);
    }
  }

  async function createPlan(event) {
    event.preventDefault();
    const epoch = accountEpoch.current;
    setLoading(true);
    setError("");
    try {
      const plan = await window.nexroute.createPlan({ idea, daysAvailable });
      if (epoch !== accountEpoch.current) return;
      setPlans((current) => [plan, ...current]);
      setSelectedId(plan.id);
      setIdea("");
      setActiveView("overview");
    } catch (requestError) {
      if (epoch === accountEpoch.current) {
        setError(requestError.message ?? "Could not generate a roadmap.");
      }
    } finally {
      if (epoch === accountEpoch.current) setLoading(false);
    }
  }

  async function deletePlan(planId) {
    if (!window.confirm("Delete this saved roadmap? This cannot be undone.")) return;
    const epoch = accountEpoch.current;
    setError("");
    try {
      await window.nexroute.deletePlan(planId);
      if (epoch !== accountEpoch.current) return;
      setPlans((current) => current.filter((plan) => plan.id !== planId));
      setSelectedId((current) => (current === planId ? null : current));
    } catch (requestError) {
      if (epoch === accountEpoch.current) {
        setError(requestError.message ?? "Could not delete the roadmap.");
      }
    }
  }

  async function saveToolProfile(toolId, profile) {
    const epoch = accountEpoch.current;
    setToolSaving(toolId);
    setToolError("");
    try {
      const result = await window.nexroute.saveToolProfile({ toolId, profile });
      if (epoch !== accountEpoch.current) return;
      setToolProfiles((current) => [...current.filter((item) => item.toolId !== toolId), result.profile]);
    } catch (requestError) {
      if (epoch === accountEpoch.current) {
        setToolError(requestError.message ?? "Could not save this tool profile.");
      }
    } finally {
      if (epoch === accountEpoch.current) setToolSaving("");
    }
  }

  async function removeToolProfile(toolId) {
    const epoch = accountEpoch.current;
    setToolSaving(toolId);
    setToolError("");
    try {
      await window.nexroute.deleteToolProfile(toolId);
      if (epoch !== accountEpoch.current) return;
      setToolProfiles((current) => current.filter((item) => item.toolId !== toolId));
    } catch (requestError) {
      if (epoch === accountEpoch.current) {
        setToolError(requestError.message ?? "Could not remove this tool profile.");
      }
    } finally {
      if (epoch === accountEpoch.current) setToolSaving("");
    }
  }

  async function updateSettings(nextSettings) {
    const epoch = accountEpoch.current;
    setSettingsSaving(true);
    setSettingsMessage("");
    try {
      const saved = await window.nexroute.saveSettings(nextSettings);
      if (epoch !== accountEpoch.current) return;
      setSettings(saved);
      setSettingsMessage("Preferences saved to your NexRoute account.");
    } catch (requestError) {
      if (epoch === accountEpoch.current) {
        setSettingsMessage(requestError.message ?? "Could not save preferences.");
      }
    } finally {
      if (epoch === accountEpoch.current) setSettingsSaving(false);
    }
  }

  if (accountLoading) {
    return <div className="account-loading"><span className="live-dot" /> Loading NexRoute account…</div>;
  }

  if (!account) {
    return (
      <AuthScreen
        mode={authMode}
        name={authName}
        email={authEmail}
        password={authPassword}
        loading={authLoading}
        error={authError}
        onModeChange={(mode) => { setAuthMode(mode); setAuthError(""); }}
        onNameChange={setAuthName}
        onEmailChange={setAuthEmail}
        onPasswordChange={setAuthPassword}
        onSubmit={authenticate}
      />
    );
  }

  function renderPlanner() {
    return (
      <>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow"><span className="live-dot" /> NEXROUTE AI WORKSPACE</div>
            <h1>Build with a plan.<br /><span>Choose your tools.</span></h1>
            <p>Turn a project brief into a practical roadmap, then use your tool profiles to shape where each kind of work belongs.</p>
            <div className="hero-meta"><span><Icon name="spark" size={14} /> AI-generated roadmaps</span><i /><span>Account-synced workspace</span></div>
          </div>
          <div className="hero-graphic" aria-hidden="true">
            <div className="orbit orbit-one" /><div className="orbit orbit-two" />
            <div className="orbit-center"><Icon name="route" size={23} /></div>
            <span className="orbit-node node-a">B</span><span className="orbit-node node-b">T</span><span className="orbit-node node-c">R</span>
            <span className="graphic-caption">BRIEF → TOOL FIT → ROADMAP</span>
          </div>
        </section>

        <section className="planner-card">
          <div className="section-heading">
            <div><div className="eyebrow muted-eyebrow">01 / PROJECT BRIEF</div><h2>What are you building?</h2></div>
            <span className="privacy-chip remote"><span className="privacy-dot" /> Sent to NexRoute AI on submit</span>
          </div>
          <form onSubmit={createPlan}>
            <label className="sr-only" htmlFor="project-idea">Describe your project</label>
            <textarea id="project-idea" value={idea} onChange={(event) => setIdea(event.target.value)} maxLength={4000} placeholder="Describe the product, audience, and outcome you want…" />
            <div className="form-footer">
              <span className="character-count">{idea.length} / 4000</span>
              <div className="form-actions">
                <label className="deadline-select"><span>Target</span>
                  <select value={daysAvailable} onChange={(event) => setDaysAvailable(Number(event.target.value))}>
                    {[3, 5, 7, 10, 14, 21, 30].map((days) => <option key={days} value={days}>{days} days</option>)}
                  </select>
                </label>
                <button className="primary-button" disabled={loading || initializing || !idea.trim()} type="submit">
                  {loading ? "Generating roadmap…" : "Generate with NexRoute AI"} <Icon name="arrow" size={16} />
                </button>
              </div>
            </div>
          </form>
          {error && <div className="error-message" role="alert">{error}</div>}
        </section>

        <section className="metrics-grid" aria-label="Workspace overview">
          <Metric label="SAVED ROADMAPS" value={plans.length} detail="Stored in your account" icon="route" />
          <Metric label="MY TOOL PROFILES" value={toolProfiles.length} detail="Used for recommendations" icon="tools" />
          <Metric label="CURRENT ROADMAP TASKS" value={selectedTaskCount} detail={selectedPlan ? selectedPlan.aiPlan.model : "Generate a roadmap to begin"} icon="check" />
        </section>

        {initializing ? <div className="loading-state">Loading your account workspace…</div> : selectedPlan ? <PlanResults plan={selectedPlan} toolCatalog={toolCatalog} /> : <GettingStarted onOpenTools={() => setActiveView("tools")} />}
      </>
    );
  }

  function renderView() {
    if (activeView === "plans") {
      return <PlansView plans={plans} onDelete={deletePlan} onSelect={(id) => { setSelectedId(id); setActiveView("overview"); }} />;
    }
    if (activeView === "tools") {
      return <ToolsView catalog={toolCatalog} profiles={toolProfiles} error={toolError} saving={toolSaving} onSave={saveToolProfile} onDelete={removeToolProfile} />;
    }
    if (activeView === "settings") {
      return (
        <SettingsView
          account={account}
          fontScale={fontScale}
          onFontScale={setFontScale}
          onSignOut={signOut}
          onDeleteAccount={deleteAccount}
          settings={settings}
          saving={settingsSaving}
          message={settingsMessage}
          onSave={updateSettings}
        />
      );
    }
    return renderPlanner();
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" type="button" onClick={() => setActiveView("overview")}>
          <span className="brand-mark"><Icon name="route" size={19} /></span><span>NexRoute</span><span className="version-pill">BETA</span>
        </button>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <button key={item.id} className={`nav-item ${activeView === item.id ? "active" : ""}`} onClick={() => setActiveView(item.id)} type="button">
              <Icon name={item.icon} size={16} />{item.label}
              {item.id === "plans" && plans.length > 0 && <span className="nav-count">{plans.length}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-note"><div className="note-icon"><Icon name="spark" size={15} /></div><div><strong>Honest tool data</strong><p>Only user-declared tool preferences are used until verified account APIs exist.</p></div></div>
        <div className="user-row"><div className="avatar">{(account.displayName || account.email).slice(0, 1).toUpperCase()}</div><div className="user-copy"><strong>{account.displayName || "NexRoute account"}</strong><span>{account.email}</span></div></div>
      </aside>
      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{navigation.find((item) => item.id === activeView)?.label ?? "Overview"}</strong></div>
          <div className="topbar-right"><button className="theme-toggle" type="button" onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>{theme === "dark" ? "☼ Light" : "☾ Dark"}</button><span className="provider-status">{account.email}</span><span className="topbar-divider" /><span className="build-tag">BETA</span></div>
        </header>
        <div className="content-area">
          {error && <div className="error-message global-error" role="alert">{error}</div>}
          {renderView()}
        </div>
        <footer className="app-footer"><span>AI ROADMAPS · ACCOUNT-SCOPED STORAGE</span><span>NO USER API KEYS · CONNECTOR STATUS IS EXPLICIT</span></footer>
      </main>
    </div>
  );
}

function AuthScreen({ mode, name, email, password, loading, error, onModeChange, onNameChange, onEmailChange, onPasswordChange, onSubmit }) {
  const signingUp = mode === "signup";
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <a className="brand auth-brand" href="#" onClick={(event) => event.preventDefault()}>
          <span className="brand-mark"><Icon name="route" size={19} /></span><span>NexRoute</span>
        </a>
        <div className="eyebrow muted-eyebrow">YOUR PROJECT WORKSPACE</div>
        <h1>{signingUp ? "Create your account." : "Welcome back."}</h1>
        <p className="auth-intro">Sign in to sync project roadmaps and your My Tools profiles.</p>
        <form className="auth-form" onSubmit={onSubmit}>
          {signingUp && <label>Display name<input autoComplete="name" maxLength={80} required value={name} onChange={(event) => onNameChange(event.target.value)} /></label>}
          <label>Email<input autoComplete="email" type="email" maxLength={254} required value={email} onChange={(event) => onEmailChange(event.target.value)} /></label>
          <label>Password<input autoComplete={signingUp ? "new-password" : "current-password"} type="password" minLength={12} maxLength={128} required value={password} onChange={(event) => onPasswordChange(event.target.value)} /><span>Use at least 12 characters.</span></label>
          {error && <div className="error-message" role="alert">{error}</div>}
          <button className="primary-button auth-submit" disabled={loading} type="submit">{loading ? "Connecting…" : signingUp ? "Create NexRoute account" : "Sign in"} <Icon name="arrow" size={16} /></button>
        </form>
        <button className="auth-switch" type="button" onClick={() => onModeChange(signingUp ? "signin" : "signup")}>{signingUp ? "Already have an account? Sign in" : "New to NexRoute? Create an account"}</button>
        <p className="auth-footnote">Passwords are hashed by the NexRoute service. NexRoute-managed AI is not available until the backend is configured.</p>
      </section>
    </main>
  );
}

function Metric({ label, value, detail, icon }) {
  return <div className="metric-card"><div className="metric-label">{label}</div><div className="metric-value">{value}<span className="metric-icon"><Icon name={icon} /></span></div><div className="metric-foot">{detail}</div></div>;
}

function GettingStarted({ onOpenTools }) {
  return (
    <section className="empty-state">
      <div className="empty-mark"><Icon name="spark" size={20} /></div>
      <div><h3>Your roadmap starts with a real brief</h3><p>NexRoute will plan the project and use the tool profiles you configure to help guide task assignment.</p>
        <button className="secondary-button empty-action" onClick={onOpenTools} type="button">Set up My Tools <Icon name="arrow" size={14} /></button>
      </div>
    </section>
  );
}

function ToolsView({ catalog, profiles, error, saving, onSave, onDelete }) {
  return (
    <>
      <PageTitle eyebrow="WORKSPACE / MY TOOLS" title="Tell NexRoute how you work." subtitle="Set the roles you prefer each tool for. These profiles are real account data; direct provider sign-in and subscription or usage sync are not connected yet." />
      <div className="tool-notice"><strong>Usage data is not connected</strong><p>NexRoute will not read passwords, browser sessions, subscription tiers, or live usage from these products. This first layer stores your own preferences only; verified account integrations will be added only where vendors provide supported APIs.</p></div>
      {error && <div className="error-message global-error" role="alert">{error}</div>}
      <div className="tool-grid">
        {catalog.map((tool) => {
          const profile = profiles.find((item) => item.toolId === tool.id) ?? { preferredRoles: [], notes: "" };
          return <ToolProfileCard key={tool.id} tool={tool} profile={profile} saving={saving === tool.id} onSave={onSave} onDelete={onDelete} />;
        })}
      </div>
    </>
  );
}

function ToolProfileCard({ tool, profile, saving, onSave, onDelete }) {
  const [roles, setRoles] = useState(profile.preferredRoles ?? []);
  const [notes, setNotes] = useState(profile.notes ?? "");
  useEffect(() => {
    setRoles(profile.preferredRoles ?? []);
    setNotes(profile.notes ?? "");
  }, [profile.updatedAt]);
  function toggleRole(role) {
    setRoles((current) => current.includes(role) ? current.filter((item) => item !== role) : [...current, role]);
  }
  return (
    <form className="tool-card" onSubmit={(event) => { event.preventDefault(); onSave(tool.id, { preferredRoles: roles, notes }); }}>
      <div className="tool-card-heading"><div className="provider-logo">{tool.name.slice(0, 1)}</div><div><h2>{tool.name}</h2><span>Preference profile · {profile.updatedAt ? "Saved to account" : "Not set up"}</span></div><span className="connection-status">{tool.integration === "profile-only" ? "PROFILE ONLY" : "NOT CONNECTED"}</span></div>
      <fieldset className="role-picker"><legend>Prefer for</legend>{toolRoles.map((role) => <label key={role}><input type="checkbox" checked={roles.includes(role)} onChange={() => toggleRole(role)} />{role}</label>)}</fieldset>
      <label className="tool-notes-label">Notes for planning<textarea maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="For example: use this for React UI work; I prefer short, reviewable tasks." /></label>
      <div className="tool-card-actions"><button className="primary-button" type="submit" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button>{profile.updatedAt && <button className="secondary-button" type="button" disabled={saving} onClick={() => onDelete(tool.id)}><Icon name="trash" size={14} /> Remove profile</button>}</div>
      <p className="tool-profile-disclaimer">No account login, plan details, usage limits, or activity are read. Only these preferences affect recommendations.</p>
    </form>
  );
}

function SettingsView({ account, fontScale, onFontScale, onSignOut, onDeleteAccount, settings, saving, message, onSave }) {
  const [deletePassword, setDeletePassword] = useState("");
  return (
    <>
      <PageTitle eyebrow="WORKSPACE / SETTINGS" title="Your NexRoute settings." subtitle="Manage your account, appearance, and the behavior of future plans. Provider API keys are not configured in the app." />
      <section className="settings-card account-settings-card">
        <div className="eyebrow muted-eyebrow">NEXROUTE ACCOUNT</div>
        <div className="account-settings-row"><div><strong>{account.displayName || "NexRoute member"}</strong><span>{account.email}</span></div><button className="secondary-button" onClick={onSignOut} type="button">Sign out</button></div>
      </section>
      <section className="settings-card account-settings-card">
        <div className="eyebrow muted-eyebrow">APPEARANCE</div>
        <label className="preference-row">Text size<select value={fontScale} onChange={(event) => onFontScale(Number(event.target.value))}><option value={0.9}>Compact</option><option value={1}>Default</option><option value={1.1}>Large</option><option value={1.2}>Extra large</option></select></label>
        <p className="settings-local-note">Theme is controlled from the top bar and saved on this device.</p>
      </section>
      <form className="settings-card account-settings-card preference-form" onSubmit={(event) => { event.preventDefault(); onSave(settings); }}>
        <div className="eyebrow muted-eyebrow">AI PLANNING PREFERENCES</div>
        <label className="preference-row">Plan depth<select value={settings.detailLevel} onChange={(event) => onSave({ ...settings, detailLevel: event.target.value })}><option value="concise">Concise</option><option value="balanced">Balanced</option><option value="deep">Deep</option></select></label>
        <label className="preference-row">Planning priority<select value={settings.planningMode} onChange={(event) => onSave({ ...settings, planningMode: event.target.value })}><option value="balanced">Balanced</option><option value="quality">Quality first</option><option value="time">Time first</option></select></label>
        <div className="settings-message" role="status">{saving ? "Saving preferences…" : message}</div>
      </form>
      <form className="settings-card account-settings-card delete-account-card" onSubmit={(event) => {
        event.preventDefault();
        if (window.confirm("Permanently delete your NexRoute account, roadmaps, and tool profiles? This cannot be undone.")) {
          onDeleteAccount(deletePassword);
        }
      }}>
        <div className="eyebrow muted-eyebrow">ACCOUNT DATA</div>
        <p>Deleting your account permanently removes its roadmaps and tool profiles from the NexRoute database.</p>
        <label className="tool-notes-label">Confirm password<input type="password" autoComplete="current-password" maxLength={128} required value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} /></label>
        <button className="danger-button" type="submit" disabled={saving}>{saving ? "Deleting…" : "Delete NexRoute account"}</button>
      </form>
    </>
  );
}

function PlanResults({ plan, toolCatalog }) {
  const [showPrompts, setShowPrompts] = useState(false);
  const [copied, setCopied] = useState("");
  const toolNames = useMemo(() => Object.fromEntries(toolCatalog.map((tool) => [tool.id, tool.name])), [toolCatalog]);
  const masterPrompt = useMemo(() => buildMasterPrompt(plan, toolNames), [plan, toolNames]);
  async function copyPrompt(value, label) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(`${label} copied`);
    } catch {
      setCopied("Clipboard access is unavailable in this window.");
    }
  }
  const taskPrompts = plan.aiPlan.tasks.map((task, index) => {
    const assignment = plan.toolAssignments?.[index];
    const suggestedTools = assignment?.toolIds?.map((id) => toolNames[id]).filter(Boolean) ?? [];
    const target = suggestedTools.length
      ? `Preferred tool(s): ${suggestedTools.join(", ")}. This recommendation is based only on the user's saved role profile, not account usage.`
      : "No tool profile matches this task. Choose the tool yourself; NexRoute has no verified account-usage signal for it.";
    return `Task ${index + 1}: ${task.title}\nProject: ${plan.aiPlan.title}\nBrief: ${plan.idea}\nTask details: ${task.description}\nCategory: ${task.category}\n${target}\n\nWork only on this task, preserve existing project contracts, and report files changed plus verification performed.`;
  });
  return (
    <section className="results-section">
      <div className="section-heading results-heading">
        <div><div className="eyebrow muted-eyebrow">02 / GENERATED ROADMAP</div><h2>Your project plan</h2></div>
        <span className="roadmap-deadline">Target: {plan.daysAvailable} days</span>
      </div>
      <AiRoadmap plan={plan.aiPlan} assignments={plan.toolAssignments} toolNames={toolNames} />
      <div className="prompt-studio">
        <div className="prompt-studio-heading"><div><div className="eyebrow muted-eyebrow">PROMPT STUDIO</div><h3>Take the plan into your tools</h3><p>Generate a master prompt from the roadmap. It uses saved roadmap content and does not execute work in another app.</p></div><button className="secondary-button" type="button" onClick={() => setShowPrompts((current) => !current)}>{showPrompts ? "Hide prompt" : "Show master prompt"}</button></div>
        {showPrompts && <div className="prompt-output"><pre>{masterPrompt}</pre><button className="primary-button" type="button" onClick={() => copyPrompt(masterPrompt, "Master prompt")}>Copy master prompt</button><div className="task-prompt-list">{taskPrompts.map((prompt, index) => <details key={index}><summary>Task {String(index + 1).padStart(2, "0")} prompt · {plan.aiPlan.tasks[index].title}</summary><pre>{prompt}</pre><button className="secondary-button" type="button" onClick={() => copyPrompt(prompt, `Task ${index + 1} prompt`)}>Copy task prompt</button></details>)}</div>{copied && <span role="status">{copied}</span>}</div>}
      </div>
      <p className="roadmap-disclaimer">Task-hour figures and priorities are estimates generated by {plan.aiPlan.provider}, not guarantees. Review the scope before relying on them.</p>
    </section>
  );
}

function buildMasterPrompt(plan, toolNames) {
  const taskLines = plan.aiPlan.tasks.map((task, index) => {
    const suggestedTools = plan.toolAssignments?.[index]?.toolIds?.map((id) => toolNames[id]).filter(Boolean) ?? [];
    const target = suggestedTools.length ? `Suggested tool(s): ${suggestedTools.join(", ")} (based on saved role preferences).` : "Tool: choose manually; no matching profile is configured.";
    return `${index + 1}. ${task.title} [${task.category}]\n   ${task.description}\n   ${target}`;
  }).join("\n");
  return `You are helping build: ${plan.aiPlan.title}\n\nProject brief:\n${plan.idea}\n\nApproved roadmap:\n${taskLines}\n\nProject summary:\n${plan.aiPlan.summary}\n\nWork in small, reviewable increments. Preserve the roadmap's scope, explain assumptions, and ask before making destructive changes or adding dependencies. Report what changed and how it was verified.`;
}

function AiRoadmap({ plan, assignments = [], toolNames }) {
  return (
    <section className="ai-roadmap">
      <div className="ai-roadmap-heading">
        <div><div className="eyebrow muted-eyebrow">GENERATED WITH {plan.model.toUpperCase()}</div><h3>{plan.title}</h3></div>
        <span className="completed-badge"><Icon name="spark" size={13} /> {plan.provider}</span>
      </div>
      <p className="ai-roadmap-summary">{plan.summary}</p>
      <ol className="ai-task-list">
        {plan.tasks.map((task, index) => (
          <li className="ai-task" key={`${task.title}-${index}`}>
            <span className="ai-task-index">{String(index + 1).padStart(2, "0")}</span>
            <div className="ai-task-copy"><strong>{task.title}</strong><span>{task.description}</span><span className="task-tool-fit">Tool fit: {assignments[index]?.toolIds?.map((id) => toolNames[id]).filter(Boolean).join(" / ") || "Choose manually"}{assignments[index]?.role ? ` · ${assignments[index].role}` : ""}</span></div>
            <div className="ai-task-meta"><span className={`priority-badge priority-${task.priority}`}>{task.priority}</span><span>{task.estimatedHours}h est.</span></div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function PlansView({ plans, onDelete, onSelect }) {
  return (
    <>
      <PageTitle eyebrow="WORKSPACE / PROJECTS" title="Project plans" subtitle="Your account's AI-generated roadmaps." />
      {plans.length ? (
        <div className="panel saved-plans">
          {plans.map((plan) => (
            <article className="saved-plan-row" key={plan.id}>
              <button className="saved-plan-select" onClick={() => onSelect(plan.id)} type="button">
                <span className="saved-plan-icon"><Icon name="route" size={16} /></span>
                <span className="saved-plan-copy"><strong>{plan.aiPlan.title}</strong><span>{new Date(plan.createdAt).toLocaleDateString()} <i /> {plan.aiPlan.tasks.length} tasks <i /> {plan.aiPlan.model}</span></span>
                <Icon name="arrow" size={16} />
              </button>
              <button className="plan-delete" aria-label={`Delete ${plan.aiPlan.title}`} onClick={() => onDelete(plan.id)} type="button"><Icon name="trash" size={15} /></button>
            </article>
          ))}
        </div>
      ) : <div className="empty-state"><div className="empty-mark"><Icon name="route" size={20} /></div><div><h3>No saved roadmaps</h3><p>Create a roadmap from the Overview. Plans are scoped to your account.</p></div></div>}
    </>
  );
}

function PageTitle({ eyebrow, title, subtitle }) {
  return <div className="page-title"><div className="eyebrow muted-eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>;
}

export default App;
