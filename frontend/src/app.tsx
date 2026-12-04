import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Navigate,
  NavLink,
  Link,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { DropdownMenu } from "radix-ui";
import {
  Activity,
  Building2,
  ChevronDown,
  Eye,
  EyeOff,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Network,
  Settings,
  Sun,
  Users,
  Zap,
} from "lucide-react";
import { api, ApiError, type Role, type User } from "./lib/api";
import { Button } from "./components/ui/button";
import { Overview } from "./overview";
import { PowerPlants } from "./plant-directory";
import { SubstationView } from "./substation-view";
import { EngineerWorkload } from "./engineer-workload";
import { roleNames } from "./lib/roles";
import { DetailPreviews } from "./detail-links";

export const sessionKey = ["session"] as const;
const WorkQueue = lazy(() =>
  import("./work-queue").then((module) => ({ default: module.WorkQueue })),
);
const TdpProjectList = lazy(() =>
  import("./work-queue").then((module) => ({ default: module.TdpProjectList })),
);

const modules = [
  {
    path: "overview",
    title: "Overview",
    icon: LayoutDashboard,
  },
  {
    path: "power-plants",
    title: "Power Plants",
    icon: Building2,
  },
  {
    path: "tdp-projects",
    title: "TDP Project List",
    icon: Network,
  },
  {
    path: "substations",
    title: "Substation View",
    icon: Zap,
  },
  {
    path: "activities",
    title: "Activities",
    icon: Activity,
  },
  {
    path: "engineer-workload",
    title: "Engineer Workload",
    icon: Users,
  },
  {
    path: "reports",
    title: "Reports",
    icon: FileText,
    roles: ["MANAGER", "SENIOR_HEAD"],
  },
  {
    path: "settings",
    title: "Settings",
    icon: Settings,
    roles: ["MANAGER"],
  },
];

function allowed(module: (typeof modules)[number], role: Role) {
  return !module.roles || module.roles.includes(role);
}
function Brand({ showSubtitle = true }: { showSubtitle?: boolean }) {
  return (
    <div className="brand">
      <img
        className="brand-wordmark"
        src="/ngcp-wordmark.jpg"
        alt="NGCP"
        width={1280}
        height={720}
      />
      {showSubtitle && <small>SISD Management System</small>}
    </div>
  );
}
function ThemeToggle() {
  const [dark, setDark] = useState(
    () => document.documentElement.dataset.theme === "dark",
  );
  const label = dark ? "Light mode" : "Dark mode";
  const Icon = dark ? Sun : Moon;
  return (
    <Button
      className="theme-toggle"
      onClick={() => {
        const next = dark ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem("ngcp-theme", next);
        } catch {}
        setDark(!dark);
      }}
    >
      <Icon size={16} aria-hidden="true" />
      {label}
    </Button>
  );
}
function Login() {
  const cache = useQueryClient();
  const [show, setShow] = useState(false);
  const [validation, setValidation] = useState("");
  const login = useMutation({
    gcTime: 0,
    mutationFn: async (body: { email: string; password: string }) => {
      await api("/auth/login", { method: "POST", body });
      return api<User>("/auth/me");
    },
    async onSuccess(user) {
      await cache.cancelQueries();
      cache.removeQueries({
        predicate: (q) => q.queryKey[0] !== sessionKey[0],
      });
      cache.setQueryData(sessionKey, user);
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email") ?? "").trim();
    const password = String(values.get("password") ?? "");
    login.reset();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password)
      return setValidation("Enter a valid email address and your password.");
    setValidation("");
    login.mutate({ email, password });
  }
  const error =
    validation ||
    (login.isError
      ? login.error instanceof ApiError && login.error.status === 401
        ? "The email or password is incorrect."
        : login.error instanceof ApiError && login.error.status === 429
          ? "Too many sign-in attempts. Try again shortly."
          : "Sign-in is unavailable. Try again."
      : "");
  return (
    <main className="login">
      <section className="login-card">
        <ThemeToggle />
        <Brand showSubtitle={false} />
        <h1>SISD Management System</h1>
        <form onSubmit={submit} noValidate>
          <label htmlFor="email">Email</label>
          <input
            type="email"
            id="email"
            name="email"
            autoComplete="username"
            required
            aria-describedby={error ? "login-error" : undefined}
          />
          <label htmlFor="password">Password</label>
          <div className="password-field">
            <input
              id="password"
              name="password"
              type={show ? "text" : "password"}
              autoComplete="current-password"
              required
              aria-describedby={error ? "login-error" : undefined}
            />
            <Button
              className="icon-button"
              aria-label={show ? "Hide password" : "Show password"}
              onClick={() => setShow(!show)}
            >
              {show ? <EyeOff size={19} /> : <Eye size={19} />}
            </Button>
          </div>
          {error && (
            <p id="login-error" className="error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" className="primary" disabled={login.isPending}>
            {login.isPending ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </section>
    </main>
  );
}
function AppSidebar({
  user,
  open,
  close,
}: {
  user: User;
  open: boolean;
  close: () => void;
}) {
  const cache = useQueryClient();
  const logout = useMutation({
    mutationFn: async () => {
      try {
        await api("/auth/logout", { method: "POST" });
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
      }
    },
    async onSuccess() {
      await cache.cancelQueries();
      cache.setQueryData(sessionKey, null);
      cache.removeQueries({
        predicate: (q) => q.queryKey[0] !== sessionKey[0],
      });
    },
  });
  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  const accessible = modules.filter((module) => allowed(module, user.role));
  const link = ({ path, title, icon: Icon }: (typeof modules)[number]) => (
    <NavLink key={path} to={"/" + path} onClick={close}>
      <Icon size={17} aria-hidden="true" />
      {title}
    </NavLink>
  );
  return (
    <aside id="sidebar" className={"sidebar " + (open ? "open" : "")}>
      <Brand />
      <nav aria-label="Workspace">
        <p className="nav-caption">Workspace</p>
        {accessible.filter((item) => item.path !== "settings").map(link)}
        {user.role === "MANAGER" && (
          <div className="management">
            <p className="nav-caption">Management</p>
            {accessible.filter((item) => item.path === "settings").map(link)}
          </div>
        )}
      </nav>
      <div className="account-wrap">
        <ThemeToggle />
        {logout.isError && <p role="alert">Sign-out failed. Try again.</p>}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button className="account" disabled={logout.isPending}>
              <span className="avatar">{initials}</span>
              <span>
                <strong title={user.name}>{user.name}</strong>
                <small>{roleNames[user.role]}</small>
              </span>
              <ChevronDown size={14} aria-hidden="true" />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className="account-menu"
              side="top"
              align="start"
              sideOffset={6}
            >
              <DropdownMenu.Item onSelect={() => logout.mutate()}>
                <LogOut size={16} /> Sign out
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </aside>
  );
}
function Layout({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <AppSidebar
        key={pathname}
        user={user}
        open={open}
        close={() => setOpen(false)}
      />
      <main id="main" className="main">
        <div className="mobile-bar">
          <Button
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-expanded={open}
            aria-controls="sidebar"
            onClick={() => setOpen(!open)}
          >
            <Menu size={20} />
          </Button>
          <strong>NGCP Project Monitoring</strong>
        </div>
        <DetailPreviews user={user}><Outlet context={user} /></DetailPreviews>
      </main>
    </div>
  );
}
function LegacyTdpProjects() {
  const { search } = useLocation();
  return <Navigate to={"/tdp-projects" + search} replace />;
}

function PlaceholderPage({
  module,
  role,
}: {
  module: (typeof modules)[number];
  role: Role;
}) {
  if (!allowed(module, role)) return <Navigate to="/overview" replace />;
  const Icon = module.icon;
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">Project Performance / {module.title}</p>
          <h1>{module.title}</h1>
        </div>
      </header>
      <section className="placeholder">
        <span className="placeholder-icon" aria-hidden="true">
          <Icon size={20} />
        </span>
        <div>
          <h2>Module under development</h2>
          <Link to="/overview">Back to Overview</Link>
        </div>
      </section>
    </>
  );
}
export function App() {
  const cache = useQueryClient();
  const priorUser = useRef<string | undefined>(undefined);
  const session = useQuery({
    queryKey: sessionKey,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      try {
        return await api<User>("/auth/me", { signal });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
  });
  const currentUser = session.data?.id;
  useEffect(() => {
    const previous = priorUser.current;
    priorUser.current = currentUser;
    if (previous && previous !== currentUser) {
      const predicate = (query: { queryKey: readonly unknown[] }) =>
        query.queryKey[1] === previous;
      void cache.cancelQueries({ predicate });
      cache.removeQueries({ predicate });
    }
  }, [cache, currentUser]);
  if (session.isPending)
    return (
      <main className="session-state" role="status">
        Checking session…
      </main>
    );
  if (session.isError)
    return (
      <main className="session-state">
        <p role="alert">Could not verify your session.</p>
        <Button onClick={() => void session.refetch()}>Try again</Button>
      </main>
    );
  const user = session.data;
  return (
    <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to="/overview" replace /> : <Login />}
      />
      <Route
        element={
          user ? (
            <Layout key={user.id} user={user} />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      >
        <Route path="overview" element={<Overview />} />
        <Route path="power-plants" element={<PowerPlants />} />
        <Route path="tdp-mother-projects" element={<LegacyTdpProjects />} />
        <Route
          path="tdp-projects"
          element={
            <Suspense fallback={<p role="status">Loading TDP projects…</p>}>
              <TdpProjectList />
            </Suspense>
          }
        />
        <Route path="substations" element={<SubstationView />} />
        <Route
          path="activities"
          element={
            <Suspense fallback={<p role="status">Loading activities…</p>}>
              <WorkQueue key="activities" />
            </Suspense>
          }
        />
        <Route
          path="memos"
          element={<Navigate to="/activities?tab=memos" replace />}
        />
        <Route path="engineer-workload" element={<EngineerWorkload />} />
        {user &&
          modules
            .filter(
              (module) =>
                ![
                  "overview",
                  "power-plants",
                  "tdp-projects",
                  "substations",
                  "activities",
                  "memos",
                  "engineer-workload",
                ].includes(module.path),
            )
            .map((module) => (
              <Route
                key={module.path}
                path={module.path}
                element={<PlaceholderPage module={module} role={user.role} />}
              />
            ))}
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Route>
    </Routes>
  );
}
