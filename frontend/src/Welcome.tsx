import { useState } from "react";

import { Link, useNavigate } from "react-router-dom";
type Role = "client" | "designer" | null;

export default function Welcome({ onContinue, busy = false, error = "" }: {
  onContinue?: (role: "customer" | "designer") => void;
  busy?: boolean;
  error?: string;
}) {
  const [selected, setSelected] = useState<Role>(null);
  const navigate = useNavigate();

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        backgroundColor: "#0a0f18",
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      }}
    >
      <div
        style={{
          width: "min(100%, 390px)",
          minHeight: "min(844px, 100dvh)",
          backgroundColor: "#0E1621",
          borderRadius: 24,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          position: "relative",
          boxShadow: "0 32px 80px rgba(0,0,0,0.6)",
        }}
      >
        {/* Ambient top glow */}
        <div
          style={{
            position: "absolute",
            top: -60,
            left: "50%",
            transform: "translateX(-50%)",
            width: 300,
            height: 200,
            background:
              "radial-gradient(ellipse at center, rgba(36,129,204,0.18) 0%, transparent 70%)",
            pointerEvents: "none",
            zIndex: 0,
          }}
        />

        {/* Content */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            padding: "52px 24px 32px",
            position: "relative",
            zIndex: 1,
          }}
        >
          {/* Header */}
          <div style={{ marginBottom: 44 }}>
            <h1
              style={{
                margin: 0,
                fontSize: 28,
                fontWeight: 700,
                color: "#F5F5F5",
                letterSpacing: "-0.5px",
              }}
            >
              DesGo
            </h1>
            <p
              style={{
                margin: "6px 0 0",
                fontSize: 14,
                color: "#7B8EA0",
                fontWeight: 400,
                letterSpacing: "0.1px",
              }}
            >
              Дизайн, монтаж и код — в одном месте.
            </p>
          </div>

          {/* Hero Illustration */}
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              marginBottom: 44,
            }}
          >
            <HeroIllustration />
          </div>

          {/* Role selection label */}
          <p
            style={{
              margin: "0 0 16px",
              fontSize: 12,
              fontWeight: 600,
              color: "#5A7A9A",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
            }}
          >
            Выберите роль
          </p>

          {/* Role Cards */}
          <div style={{ display: "flex", gap: 12, marginBottom: "auto" }}>
            <RoleCard
              id="client"
              title="Я заказчик"
              description="Опишите задачу, укажите бюджет и получите предложения."
              icon={<BriefcaseIcon active={selected === "client"} />}
              selected={selected === "client"}
              onSelect={() =>
                setSelected(selected === "client" ? null : "client")
              }
            />
            <RoleCard
              id="designer"
              title="Я исполнитель"
              description="Просматривайте задачи, отправляйте портфолио и зарабатывайте."
              icon={<PaletteIcon active={selected === "designer"} />}
              selected={selected === "designer"}
              onSelect={() =>
                setSelected(selected === "designer" ? null : "designer")
              }
            />
          </div>

          {/* Bottom Action */}
          <div style={{ paddingTop: 32 }}>
            {error && <p role="alert" style={{ color: "#ff9a9a", marginBottom: 12 }}>{error}</p>}
            <button
              onClick={() => {
                const role = selected === "designer" ? "designer" : "customer";
                if (onContinue) onContinue(role);
                else navigate(`/auth?role=${role}`);
              }}
              style={{
                width: "100%",
                height: 54,
                backgroundColor: selected ? "#2481CC" : "#1A2D40",
                border: "none",
                borderRadius: 16,
                color: selected ? "#FFFFFF" : "#3A5570",
                fontSize: 16,
                fontWeight: 600,
                letterSpacing: "0.01em",
                cursor: selected ? "pointer" : "default",
                transition:
                  "background-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease",
                boxShadow: selected
                  ? "0 4px 20px rgba(36,129,204,0.35)"
                  : "none",
                fontFamily: "inherit",
              }}
              disabled={!selected || busy}
            >
              {busy ? "Сохраняем…" : "Продолжить"}
            </button>
            <p
              style={{
                margin: "12px 0 0",
                textAlign: "center",
                fontSize: 11.5,
                color: "#3D5268",
                lineHeight: 1.5,
              }}
            >
              {!onContinue && <Link
                to="/auth"
                style={{ color: "#7B9AB8", display: "block", marginBottom: 12 }}
              >
                Уже есть аккаунт? Войти
              </Link>}
              Перед началом работы прочитайте{" "}
              <Link
                to="/terms"
                style={{
                  color: "#4A7AA0",
                  textDecoration: "underline",
                  cursor: "pointer",
                }}
              >
                Условиями использования
              </Link>
              .
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function RoleCard({
  title,
  description,
  icon,
  selected,
  onSelect,
}: {
  id: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      onClick={onSelect}
      style={{
        flex: 1,
        backgroundColor: selected ? "#152232" : "#17212B",
        border: selected ? "1.5px solid #2481CC" : "1.5px solid #1F2E3D",
        borderRadius: 16,
        padding: "20px 16px",
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 12,
        cursor: "pointer",
        transition:
          "border-color 0.2s ease, background-color 0.2s ease, box-shadow 0.2s ease",
        boxShadow: selected
          ? "inset 0 0 0 0.5px rgba(36,129,204,0.3), 0 4px 16px rgba(36,129,204,0.12)"
          : "none",
        textAlign: "left",
        fontFamily: "inherit",
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* Selected glow blob */}
      {selected && (
        <div
          style={{
            position: "absolute",
            top: -20,
            right: -20,
            width: 80,
            height: 80,
            borderRadius: "50%",
            background:
              "radial-gradient(circle, rgba(36,129,204,0.2) 0%, transparent 70%)",
            pointerEvents: "none",
          }}
        />
      )}

      {/* Icon */}
      <div
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          backgroundColor: selected ? "rgba(36,129,204,0.15)" : "#1F2E3D",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transition: "background-color 0.2s ease",
        }}
      >
        {icon}
      </div>

      {/* Text */}
      <div>
        <div
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: selected ? "#F5F5F5" : "#B8C8D8",
            marginBottom: 6,
            letterSpacing: "-0.1px",
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontSize: 12,
            color: selected ? "#7B9AB8" : "#4A6278",
            lineHeight: 1.55,
            fontWeight: 400,
          }}
        >
          {description}
        </div>
      </div>

      {/* Selected indicator dot */}
      {selected && (
        <div
          style={{
            position: "absolute",
            top: 14,
            right: 14,
            width: 8,
            height: 8,
            borderRadius: "50%",
            backgroundColor: "#2481CC",
            boxShadow: "0 0 6px rgba(36,129,204,0.7)",
          }}
        />
      )}
    </button>
  );
}

function HeroIllustration() {
  return (
    <svg
      width="180"
      height="148"
      viewBox="0 0 180 148"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Ground glow */}
      <ellipse cx="90" cy="130" rx="60" ry="10" fill="rgba(36,129,204,0.12)" />

      {/* Back folder */}
      <rect
        x="34"
        y="44"
        width="88"
        height="66"
        rx="10"
        fill="#17212B"
        stroke="#1F3048"
        strokeWidth="1.5"
      />
      <path
        d="M34 54C34 48.477 38.477 44 44 44H68L76 54H34Z"
        fill="#1A2C40"
        stroke="#1F3048"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Main folder */}
      <rect
        x="44"
        y="52"
        width="92"
        height="70"
        rx="11"
        fill="#1C2D3F"
        stroke="#253D54"
        strokeWidth="1.5"
      />
      <path
        d="M44 64C44 57.925 48.925 53 55 53H78L87 64H44Z"
        fill="#213446"
        stroke="#253D54"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Folder top shine */}
      <rect
        x="44"
        y="52"
        width="92"
        height="20"
        rx="11"
        fill="url(#folderShine)"
        opacity="0.25"
      />

      {/* Pen tool */}
      <g transform="translate(72, 72)">
        <path
          d="M18 2L26 10L10 26L2 26L2 18L18 2Z"
          fill="none"
          stroke="#2481CC"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M14 6L22 14"
          stroke="#2481CC"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="4" cy="24" r="2" fill="#2481CC" opacity="0.6" />
      </g>

      {/* Sparkle top right */}
      <g transform="translate(136, 34)">
        <line
          x1="6"
          y1="0"
          x2="6"
          y2="12"
          stroke="#2481CC"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.7"
        />
        <line
          x1="0"
          y1="6"
          x2="12"
          y2="6"
          stroke="#2481CC"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.7"
        />
        <line
          x1="1.8"
          y1="1.8"
          x2="10.2"
          y2="10.2"
          stroke="#2481CC"
          strokeWidth="1"
          strokeLinecap="round"
          opacity="0.35"
        />
        <line
          x1="10.2"
          y1="1.8"
          x2="1.8"
          y2="10.2"
          stroke="#2481CC"
          strokeWidth="1"
          strokeLinecap="round"
          opacity="0.35"
        />
      </g>

      {/* Small sparkle left */}
      <g transform="translate(26, 60)">
        <line
          x1="4"
          y1="0"
          x2="4"
          y2="8"
          stroke="#4A8AAA"
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.6"
        />
        <line
          x1="0"
          y1="4"
          x2="8"
          y2="4"
          stroke="#4A8AAA"
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.6"
        />
      </g>

      {/* Floating dots */}
      <circle cx="148" cy="72" r="3" fill="#2481CC" opacity="0.5" />
      <circle cx="156" cy="80" r="2" fill="#2481CC" opacity="0.3" />
      <circle cx="144" cy="84" r="1.5" fill="#2481CC" opacity="0.25" />

      {/* Bottom badge */}
      <rect
        x="62"
        y="108"
        width="56"
        height="22"
        rx="11"
        fill="#17212B"
        stroke="#253D54"
        strokeWidth="1"
      />
      <circle cx="76" cy="119" r="4" fill="#2481CC" opacity="0.8" />
      <rect x="84" y="115" width="26" height="3" rx="1.5" fill="#3A5268" />
      <rect x="84" y="121" width="18" height="2.5" rx="1.25" fill="#2A3D50" />

      <defs>
        <linearGradient
          id="folderShine"
          x1="44"
          y1="52"
          x2="136"
          y2="72"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#ffffff" stopOpacity="0.4" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function BriefcaseIcon({ active }: { active: boolean }) {
  const color = active ? "#2481CC" : "#4A6278";
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
      <rect
        x="2"
        y="7"
        width="18"
        height="13"
        rx="3"
        stroke={color}
        strokeWidth="1.6"
      />
      <path
        d="M7 7V5C7 3.895 7.895 3 9 3H13C14.105 3 15 3.895 15 5V7"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M2 12H20"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.5"
      />
      <circle cx="11" cy="12" r="1.5" fill={color} opacity="0.7" />
    </svg>
  );
}

function PaletteIcon({ active }: { active: boolean }) {
  const color = active ? "#2481CC" : "#4A6278";
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
      <path
        d="M11 2C6.03 2 2 6.03 2 11C2 15.97 6.03 20 11 20C11.83 20 12.5 19.33 12.5 18.5C12.5 18.11 12.35 17.76 12.11 17.5C11.88 17.24 11.73 16.9 11.73 16.5C11.73 15.67 12.4 15 13.23 15H15C17.76 15 20 12.76 20 10C20 5.58 15.97 2 11 2Z"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="6.5" cy="11" r="1.2" fill={color} />
      <circle cx="8.5" cy="7.5" r="1.2" fill={color} opacity="0.75" />
      <circle cx="13.5" cy="7.5" r="1.2" fill={color} opacity="0.75" />
      <circle cx="15.5" cy="11" r="1.2" fill={color} opacity="0.5" />
    </svg>
  );
}
