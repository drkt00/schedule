import { useMemo } from "react";
import type { AdminOverview } from "../api/admin";
import { ROLE_LABEL } from "../types";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Cell
} from "recharts";

interface AdminAnalyticsProps {
  overview: AdminOverview | null;
}

const ROLE_COLORS = ["#2563eb", "#10b981", "#f97316", "#0ea5e9"];
const SERIES_COLOR_PRIMARY = "#2563eb";

const formatNumber = (value: number): string => value.toLocaleString("uk-UA");
const formatTooltipValue = (value: number | string): string => {
  const numeric = typeof value === "number" ? value : Number(value);
  return formatNumber(Number.isFinite(numeric) ? numeric : 0);
};

const formatMinutes = (minutes: number): string => {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return "0 хв";
  }
  if (minutes < 1) {
    const seconds = Math.max(5, Math.round(minutes * 60));
    return `${formatNumber(seconds)} с`;
  }
  if (minutes < 60) {
    return `${formatNumber(Math.round(minutes))} хв`;
  }
  const hours = minutes / 60;
  if (hours < 10) {
    return `${hours.toFixed(1)} год`;
  }
  return `${formatNumber(Math.round(hours))} год`;
};

const formatSeconds = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "0 с";
  }
  if (seconds >= 120) {
    return `${formatNumber(Math.round(seconds / 60))} хв`;
  }
  return `${formatNumber(Math.round(seconds))} с`;
};

const AdminAnalytics = ({ overview }: AdminAnalyticsProps) => {
  const analytics = overview?.analytics ?? null;

  const headlineMetrics = useMemo(() => {
    if (!analytics) {
      return [] as Array<{ label: string; value: string; hint?: string }>;
    }

    return [
      {
        label: "Студенти у системі",
        value: formatNumber(analytics.studentsInSystem),
        hint: "Активні студентські акаунти"
      },
      {
        label: "Викладачі у системі",
        value: formatNumber(analytics.teachersInSystem),
        hint: "Користувачі з роллю викладача"
      },
      {
        label: "Активні акаунти",
        value: formatNumber(analytics.usersWithActiveSessions),
        hint: `${formatNumber(analytics.activeSessions)} активних сесій зараз`
      },
      {
        label: "Економія часу",
        value: formatMinutes(analytics.estimatedTimeSavedMinutes),
        hint: `≈ ${formatNumber(analytics.estimatedTimeSavedHours)} год щомісячно`
      }
    ];
  }, [analytics]);

  const roleDistribution = useMemo(() => {
    if (!overview) {
      return [] as Array<{ name: string; value: number }>;
    }
    return [
      {
        name: ROLE_LABEL.student,
        value: overview.students.length
      },
      {
        name: ROLE_LABEL.teacher,
        value: overview.teachers.length
      },
      {
        name: ROLE_LABEL.dean,
        value: overview.deans.length
      }
    ].filter((item) => item.value > 0);
  }, [overview]);

  const peakActivityData = useMemo(() => {
    if (!analytics || analytics.peakActivity.length === 0) {
      return [] as Array<{ hourLabel: string; count: number }>;
    }
    return [...analytics.peakActivity]
      .sort((a, b) => Number(a.hour) - Number(b.hour))
      .map((entry) => {
        const startHour = Number(entry.hour);
        const endHour = (startHour + 1) % 24;
        const label = `${startHour.toString().padStart(2, "0")}:00–${endHour
          .toString()
          .padStart(2, "0")}:00`;
        return {
          hourLabel: label,
          count: entry.count
        };
      });
  }, [analytics]);

  const systemHealth = useMemo(() => {
    if (!analytics) {
      return [] as Array<{ label: string; value: string }>;
    }
    return [
      {
        label: "Середній час завантаження сторінки розкладу",
        value: `${(analytics.averageScheduleLoadMs / 1000).toFixed(2)} с`
      },
      {
        label: "Стабільність (uptime системи)",
        value: `${analytics.uptimePercentage.toFixed(2)}%`
      },
      {
        label: "Обсяг зекономленого паперу",
        value: `${formatNumber(analytics.paperSavedSheets)} стор.`
      },
      {
        label: "Скорочення часу на оновлення розкладу адміністрацією",
        value: formatMinutes(analytics.adminUpdateTimeSavedMinutes)
      },
      {
        label: "Кількість помилок, виправлених автоматично",
        value: formatNumber(analytics.autoResolvedIncidents)
      },
      {
        label: "Час від подання зміни до її оприлюднення",
        value: formatMinutes(analytics.averageChangePublishMinutes)
      },
      {
        label: "Зменшення накладок у розкладі",
        value: `${formatNumber(analytics.conflictReductionPercent)}%`
      },
      {
        label: "Час оновлення розкладу (видимість змін)",
        value: formatSeconds(analytics.updatePropagationSeconds)
      }
    ];
  }, [analytics]);

  if (!overview || !analytics) {
    return (
      <div className="admin-analytics__placeholder">
        <p>Очікуємо на дані аналітики...</p>
      </div>
    );
  }

  return (
    <section className="admin-analytics" aria-label="Аналітична панель адміністратора">
      <div className="admin-analytics__summary">
        {headlineMetrics.map((metric) => (
          <article key={metric.label} className="analytics-card analytics-card--metric">
            <h3>{metric.label}</h3>
            <p>{metric.value}</p>
            {metric.hint && <span>{metric.hint}</span>}
          </article>
        ))}
      </div>

      <div className="admin-analytics__grid">
        <article className="analytics-card">
          <header>
            <h3>Розподіл користувачів</h3>
            <span>Частка ролей серед акаунтів</span>
          </header>
          {roleDistribution.length > 0 ? (
            <div className="analytics-chart">
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie
                    data={roleDistribution}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={55}
                    outerRadius={90}
                    paddingAngle={4}
                  >
                    {roleDistribution.map((entry, index) => (
                      <Cell key={entry.name} fill={ROLE_COLORS[index % ROLE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={formatTooltipValue} />
                  <Legend verticalAlign="bottom" height={36} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="analytics-empty">Немає користувачів для показу.</p>
          )}
        </article>

        <article className="analytics-card">
          <header>
            <h3>Пікові години активності</h3>
            <span>Коли користувачі найчастіше відкривають розклад</span>
          </header>
          {peakActivityData.length > 0 ? (
            <div className="analytics-chart">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={peakActivityData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="hourLabel" tick={{ fontSize: 12 }} interval={0} angle={-25} dy={10} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={36} />
                  <Tooltip formatter={formatTooltipValue} />
                  <Bar dataKey="count" fill={SERIES_COLOR_PRIMARY} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="analytics-empty">За останні 30 днів активність була мінімальною.</p>
          )}
        </article>

        <article className="analytics-card analytics-card--wide">
          <header>
            <h3>Показники стабільності</h3>
            <span>Ефективність, надійність та якість сервісу</span>
          </header>
          <ul className="analytics-stat-list">
            {systemHealth.map((item) => (
              <li key={item.label}>
                <span>{item.label}</span>
                <strong>{item.value}</strong>
              </li>
            ))}
          </ul>
        </article>
      </div>
    </section>
  );
};

export default AdminAnalytics;
