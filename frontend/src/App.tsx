import { useEffect } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import {
  BriefcaseBusiness,
  Compass,
  Plus,
  UserRound,
  ShieldCheck,
  LogOut,
  Palette,
} from "lucide-react";
import { useAuth } from "./store";
import { api, post } from "./api";
import type { User } from "./types";
import { Avatar, rub } from "./ui";
import Welcome from "./Welcome";
import { AuthPage, TermsPage } from "./pages/Auth";
import {
  OrdersPage,
  CreateOrderPage,
  DesignersPage,
  DesignerPage,
} from "./pages/Marketplace";
import { OrderPage } from "./pages/Order";
import { ProfilePage } from "./pages/Profile";
import { AdminPage } from "./pages/Admin";
import { ChannelGate } from './Growth';

function Protected() {
  const user = useAuth((s) => s.user);
  return user ? <Shell /> : <Navigate to="/auth" replace />;
}
function Shell() {
  const user = useAuth((s) => s.user)!,
    clear = useAuth((s) => s.clear),
    location = useLocation();
  useEffect(() => {
    api<User>("/me")
      .then(useAuth.getState().setUser)
      .catch(() => {});
  }, [location.pathname]);
  const approved = user.role === 'superadmin' || user.moderation_status === 'approved';
  const nav = [
    { to: "/orders", title: "Лента", icon: Compass },
    { to: "/my-orders", title: "Мои заказы", icon: BriefcaseBusiness },
    { to: "/designers", title: "Исполнители", icon: Palette },
    { to: "/profile", title: "Профиль", icon: UserRound },
  ].filter((item) => approved || item.to === '/profile');
  if (!approved && location.pathname !== '/profile')
    return <Navigate to="/profile" replace />;
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" to="/orders">
          DesGo<span>Услуги по запросу</span>
        </Link>
        <nav>
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to}>
              <n.icon size={21} />
              <span>{n.title}</span>
            </NavLink>
          ))}
          {user.role === "superadmin" && (
            <NavLink to="/admin">
              <ShieldCheck size={21} />
              <span>Управление</span>
            </NavLink>
          )}
        </nav>
        {approved && <Link className="button primary new-order" to="/orders/new">
          <Plus size={18} />
          Новый заказ
        </Link>}
        <div className="sidebar-bottom">
          <Link className="account" to="/profile">
            <Avatar name={user.username} url={user.avatar_url} />
            <div>
              <strong>{user.username}</strong>
              <small>{rub(user.balance)}</small>
            </div>
          </Link>
          <button
            className="text-button"
            onClick={async () => {
              try {
                await post("/auth/logout", {
                  refresh_token: useAuth.getState().refresh_token,
                });
              } catch {}
              clear();
            }}
          >
            <LogOut size={16} />
            Выйти
          </button>
        </div>
      </aside>
      <main className="main-content">
        <ChannelGate key={user.id} allowExisting={location.pathname === '/profile' || location.pathname === '/my-orders' || location.pathname === '/admin' || /^\/orders\/(?!new$)[^/]+$/.test(location.pathname)}><Outlet /></ChannelGate>
      </main>
      <nav className="mobile-nav">
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to}>
            <n.icon size={21} />
            <span>{n.title}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
export default function App() {
  const user = useAuth((s) => s.user);
  return (
    <Routes>
      <Route
        path="/"
        element={user ? <Navigate to="/orders" replace /> : <Welcome />}
      />
      <Route
        path="/auth"
        element={user ? <Navigate to="/orders" replace /> : <AuthPage />}
      />
      <Route path="/terms" element={<TermsPage />} />
      <Route element={<Protected />}>
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/my-orders" element={<OrdersPage mine />} />
        <Route path="/orders/new" element={<CreateOrderPage />} />
        <Route path="/orders/:id" element={<OrderPage />} />
        <Route path="/designers" element={<DesignersPage />} />
        <Route path="/designers/:id" element={<DesignerPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route
          path="/admin"
          element={
            user?.role === "superadmin" ? (
              <AdminPage />
            ) : (
              <Navigate to="/orders" replace />
            )
          }
        />
      </Route>
      <Route
        path="*"
        element={
          <div className="auth-page">
            <h1>Страница не найдена</h1>
            <Link className="button primary" to="/">
              На главную
            </Link>
          </div>
        }
      />
    </Routes>
  );
}
