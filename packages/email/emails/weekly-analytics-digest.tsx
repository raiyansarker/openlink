import { Heading, Link, Section, Text } from "@react-email/components";
import {
  colors,
  EmailButton,
  EmailLayout,
  emailStyles,
  type EmailLayoutProps,
} from "../src/email-ui";

type DailyClicks = { day: string; clicks: number };

export type WeeklyAnalyticsDigestEmailProps = Pick<EmailLayoutProps, "baseUrl" | "logoUrl"> & {
  workspaceName: string;
  period: string;
  clicks: string;
  previousClicks: string;
  trend: string;
  uniqueVisitors: string;
  linksClicked: string;
  comparison: string;
  peakSummary: string;
  dailyClicks: DailyClicks[];
  chartRows: { mutedLeft: string; highlighted: string; mutedRight: string }[];
  chartLabels: string;
  chartCounts: string;
  earlyWeek: string;
  lateWeek: string;
  topLinks: { title: string; clicks: string; share: string }[];
  analyticsUrl: string;
  settingsUrl: string;
};

const preview: WeeklyAnalyticsDigestEmailProps = {
  workspaceName: "North Studio",
  logoUrl: "https://olnk.tech/logo192.png",
  period: "Dec 14–20, 2026",
  clicks: "1,284",
  previousClicks: "1,036",
  trend: "Up 23.9% from 1,036 last week",
  uniqueVisitors: "912",
  linksClicked: "18",
  comparison: "23.9% more clicks than the previous week",
  peakSummary: "Friday led with 320 clicks",
  dailyClicks: [
    { day: "Mon", clicks: 128 },
    { day: "Tue", clicks: 196 },
    { day: "Wed", clicks: 305 },
    { day: "Thu", clicks: 240 },
    { day: "Fri", clicks: 320 },
    { day: "Sat", clicks: 95 },
    { day: "Sun", clicks: 0 },
  ],
  chartRows: [],
  chartLabels: "",
  chartCounts: "",
  earlyWeek: "Mon 128 · Tue 196 · Wed 305 · Thu 240",
  lateWeek: "Fri 320 · Sat 95 · Sun 0",
  topLinks: [
    { title: "Product launch", clicks: "713", share: "55.5%" },
    { title: "Documentation", clicks: "358", share: "27.9%" },
    { title: "Get started", clicks: "109", share: "8.5%" },
  ],
  analyticsUrl: "https://openlink.example/w/north-studio/analytics",
  settingsUrl: "https://openlink.example/settings/general?workspace=north-studio",
};

const formatNumber = new Intl.NumberFormat("en-US");

function chartBars(days: DailyClicks[]) {
  const peak = Math.max(0, ...days.map(({ clicks }) => clicks));
  return days.map(({ day, clicks }) => {
    const highlight = clicks > 0 && clicks === peak;
    return {
      day,
      count: formatNumber.format(clicks),
      height: clicks > 0 ? String(Math.max(3, Math.round(clicks / peak * 88))) : "0",
      color: highlight ? colors.accent : clicks ? "#b6c1cf" : "transparent",
      labelColor: highlight ? colors.accent : colors.copy,
    };
  });
}

function ClickChart({ bars }: { bars: ReturnType<typeof digestModel>["bars"] }) {
  return (
    <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} style={{ tableLayout: "fixed" }}>
      <tbody>
        <tr>
          {bars.map(({ day, count, height, color, labelColor }) => {
            return (
              <td key={day} align="center" valign="bottom" aria-label={`${day}: ${count} clicks`} style={{ borderBottom: `1px solid ${colors.border}` }}>
                <Text style={{ color: labelColor, fontSize: "11px", fontWeight: 700, margin: "0 0 5px", wordBreak: "break-word" }}>
                  {count}
                </Text>
                {height !== "0" ? (
                  <table role="presentation" aria-hidden="true" width="62%" cellPadding={0} cellSpacing={0}>
                    <tbody><tr>
                      <td height={height} style={{ backgroundColor: color, borderRadius: "4px 4px 0 0", fontSize: 0, lineHeight: 0 }}>
                        &nbsp;
                      </td>
                    </tr></tbody>
                  </table>
                ) : null}
              </td>
            );
          })}
        </tr>
        <tr>
          {bars.map(({ day }) => (
            <td key={day} align="center">
              <Text style={{ color: colors.muted, fontSize: "11px", margin: "7px 0 0" }}>{day}</Text>
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

export default function WeeklyAnalyticsDigestEmail(input: WeeklyAnalyticsDigestEmailProps = preview) {
  return digestLayout(digestModel({ ...preview, ...input }, (_, value) => value));
}

type Variable = (name: string, value: string) => string;

export function digestVariables(props: WeeklyAnalyticsDigestEmailProps) {
  const variables: Record<string, string> = {};
  digestModel(props, (key, value) => (variables[key] = value));
  return variables;
}

export function digestImport() {
  return digestLayout(digestModel(preview, (key) => `{DATA_VARIABLE:${key}}`));
}

function digestModel(props: WeeklyAnalyticsDigestEmailProps, field: Variable) {
  const bars = chartBars(props.dailyClicks).map((bar) => {
    const key = bar.day.toLowerCase();
    return {
      day: bar.day,
      count: field(key + "Clicks", bar.count),
      height: field(key + "Height", bar.height),
      color: field(key + "Color", bar.color),
      labelColor: field(key + "LabelColor", bar.labelColor),
    };
  });
  const rows = Array.from({ length: 3 }, (_, index) => {
    const link = props.topLinks[index];
    const key = `topLink${index + 1}`;
    return {
      display: field(key + "Display", link ? "table-row" : "none"),
      title: field(key + "Title", link?.title || "—"),
      count: field(key + "Clicks", link?.clicks ?? "0"),
    };
  });
  return {
    bars,
    rows,
    workspaceName: field("workspaceName", props.workspaceName),
    clicks: field("clicks", props.clicks),
    baseUrl: field("baseUrl", props.baseUrl ?? "https://openlink.example"),
    logoUrl: field("logoUrl", props.logoUrl ?? "/logo192.png"),
    period: field("period", props.period),
    comparison: field("comparison", props.comparison),
    previousClicks: field("previousClicks", props.previousClicks),
    peakSummary: field("peakSummary", props.peakSummary),
    analyticsUrl: field("analyticsUrl", props.analyticsUrl),
    settingsUrl: field("settingsUrl", props.settingsUrl),
  };
}

function digestLayout(model: ReturnType<typeof digestModel>) {
  const { bars, rows, workspaceName, clicks, baseUrl, logoUrl, period, comparison,
    previousClicks, peakSummary, analyticsUrl, settingsUrl } = model;
  return (
    <EmailLayout baseUrl={baseUrl} logoUrl={logoUrl} preview={`${clicks} clicks this week in ${workspaceName}`}>
      <Text style={{ ...emailStyles.mutedText, color: colors.accent, fontSize: "11px", fontWeight: 700, letterSpacing: "0.12em", margin: "0 0 8px" }}>
        WEEKLY ANALYTICS
      </Text>
      <Heading as="h1" style={{ ...emailStyles.heading, margin: "0 0 4px" }}>{workspaceName}</Heading>
      <Text style={{ ...emailStyles.mutedText, margin: "0 0 24px" }}>{period} · UTC</Text>

      <Section style={{ borderTop: `1px solid ${colors.border}`, padding: "18px 0 0" }}>
        <Text style={{ color: colors.ink, fontSize: "42px", fontWeight: 700, letterSpacing: "-0.055em", lineHeight: "1.05", margin: 0 }}>
          {clicks}
        </Text>
        <Text style={{ color: colors.copy, margin: "4px 0 12px", fontSize: "14px" }}>Clicks this week</Text>
        <Text style={{ ...emailStyles.mutedText, margin: 0 }}>
          <strong style={{ color: colors.ink }}>{comparison}</strong><br />
          {previousClicks} clicks the previous week
        </Text>
      </Section>

      <Section style={{ backgroundColor: "#f8fafc", borderRadius: "8px", padding: "16px", margin: "22px 0" }}>
        <Heading as="h2" style={{ color: colors.ink, fontSize: "16px", margin: "0 0 4px" }}>Clicks by day</Heading>
        <Text style={{ ...emailStyles.mutedText, fontSize: "12px", margin: "0 0 14px" }}>{peakSummary}</Text>
        <ClickChart bars={bars} />
      </Section>

      <Heading as="h2" style={{ color: colors.ink, fontSize: "16px", margin: "22px 0 8px" }}>Top links</Heading>
      <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} style={{ marginBottom: "18px" }}>
        <tbody>
          {rows.map(({ title, count, display }, index) => display === "none" ? null : (
            <tr key={index} style={{ display }}>
              <td style={{ borderBottom: `1px solid ${colors.border}`, width: "28px" }}>
                <Text style={{ color: colors.muted, fontSize: "12px", margin: "10px 0" }}>{index + 1}</Text>
              </td>
              <td style={{ borderBottom: `1px solid ${colors.border}`, paddingRight: "12px" }}>
                <Text style={{ color: colors.ink, fontSize: "14px", fontWeight: 700, margin: "10px 0", wordBreak: "break-word" }}>{title}</Text>
              </td>
              <td align="right" style={{ borderBottom: `1px solid ${colors.border}` }}>
                <Text style={{ color: colors.copy, fontSize: "13px", margin: "10px 0", whiteSpace: "nowrap" }}>{count} clicks</Text>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <EmailButton href={analyticsUrl}>View full analytics</EmailButton>
      <Text style={{ ...emailStyles.mutedText, fontSize: "12px", margin: "8px 0 0" }}>
        <Link href={settingsUrl} style={{ color: colors.muted, textDecoration: "underline" }}>Manage digest settings</Link>
      </Text>
    </EmailLayout>
  );
}
