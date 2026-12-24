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
  comparison: string;
  peakSummary: string;
  dailyClicks: DailyClicks[];
  chartRows: { mutedLeft: string; highlighted: string; mutedRight: string }[];
  chartLabels: string;
  chartCounts: string;
  earlyWeek: string;
  lateWeek: string;
  topLinks: { title: string; clicks: string }[];
  analyticsUrl: string;
  settingsUrl: string;
};

const preview: WeeklyAnalyticsDigestEmailProps = {
  workspaceName: "North Studio",
  logoUrl: "https://olnk.tech/logo192.png",
  period: "December 14–20, 2026",
  clicks: "1,284",
  previousClicks: "1,036",
  comparison: "23.9% more clicks than the previous week",
  peakSummary: "Busiest day: Friday · 320 clicks",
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
    { title: "Product launch", clicks: "713" },
    { title: "Documentation", clicks: "358" },
    { title: "Get started", clicks: "213" },
  ],
  analyticsUrl: "https://openlink.example/w/north-studio/analytics",
  settingsUrl: "https://openlink.example/settings/general?workspace=north-studio",
};

const formatNumber = new Intl.NumberFormat("en-US");

function ClickChart({ days }: { days: DailyClicks[] }) {
  const peak = Math.max(0, ...days.map(({ clicks }) => clicks));

  return (
    <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} style={{ tableLayout: "fixed" }}>
      <tbody>
        <tr>
          {days.map(({ day, clicks }) => {
            const highlight = clicks > 0 && clicks === peak;
            const height = clicks > 0 ? Math.max(3, Math.round(clicks / peak * 88)) : 0;
            const count = formatNumber.format(clicks);
            return (
              <td key={day} align="center" valign="bottom" aria-label={`${day}: ${count} clicks`} style={{ borderBottom: `1px solid ${colors.border}` }}>
                <Text style={{ color: highlight ? colors.accent : colors.copy, fontSize: "11px", fontWeight: 700, margin: "0 0 5px", wordBreak: "break-word" }}>
                  {count}
                </Text>
                {height ? (
                  <table role="presentation" aria-hidden="true" width="62%" cellPadding={0} cellSpacing={0}>
                    <tbody><tr>
                      <td height={height} style={{ backgroundColor: highlight ? colors.accent : "#b6c1cf", borderRadius: "4px 4px 0 0", fontSize: 0, lineHeight: 0 }}>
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
          {days.map(({ day }) => (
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
  const props = { ...preview, ...input };
  return (
    <EmailLayout baseUrl={props.baseUrl} logoUrl={props.logoUrl} preview={`${props.clicks} clicks this week in ${props.workspaceName}`}>
      <Text style={{ ...emailStyles.mutedText, color: colors.accent, fontSize: "11px", fontWeight: 700, letterSpacing: "0.12em", margin: "0 0 8px" }}>
        WEEKLY ANALYTICS
      </Text>
      <Heading as="h1" style={{ ...emailStyles.heading, margin: "0 0 4px" }}>{props.workspaceName}</Heading>
      <Text style={{ ...emailStyles.mutedText, margin: "0 0 24px" }}>{props.period} · UTC</Text>

      <Section style={{ borderTop: `1px solid ${colors.border}`, padding: "18px 0 0" }}>
        <Text style={{ color: colors.ink, fontSize: "42px", fontWeight: 700, letterSpacing: "-0.055em", lineHeight: "1.05", margin: 0 }}>
          {props.clicks}
        </Text>
        <Text style={{ color: colors.copy, margin: "4px 0 12px", fontSize: "14px" }}>Clicks this week</Text>
        <Text style={{ ...emailStyles.mutedText, margin: 0 }}>
          <strong style={{ color: colors.ink }}>{props.comparison}</strong><br />
          {props.previousClicks} clicks the previous week
        </Text>
      </Section>

      <Section style={{ backgroundColor: "#f8fafc", borderRadius: "8px", padding: "16px", margin: "22px 0" }}>
        <Heading as="h2" style={{ color: colors.ink, fontSize: "16px", margin: "0 0 4px" }}>Clicks by day</Heading>
        <Text style={{ ...emailStyles.mutedText, fontSize: "12px", margin: "0 0 14px" }}>{props.peakSummary}</Text>
        <ClickChart days={props.dailyClicks} />
      </Section>

      <Heading as="h2" style={{ color: colors.ink, fontSize: "16px", margin: "22px 0 8px" }}>Top links</Heading>
      <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} style={{ marginBottom: "18px" }}>
        <tbody>
          {props.topLinks.map(({ title, clicks }, index) => (
            <tr key={index}>
              <td style={{ borderBottom: `1px solid ${colors.border}`, width: "28px" }}>
                <Text style={{ color: colors.muted, fontSize: "12px", margin: "10px 0" }}>{index + 1}</Text>
              </td>
              <td style={{ borderBottom: `1px solid ${colors.border}`, paddingRight: "12px" }}>
                <Text style={{ color: colors.ink, fontSize: "14px", fontWeight: 700, margin: "10px 0", wordBreak: "break-word" }}>{title}</Text>
              </td>
              <td align="right" style={{ borderBottom: `1px solid ${colors.border}` }}>
                <Text style={{ color: colors.copy, fontSize: "13px", margin: "10px 0", whiteSpace: "nowrap" }}>{clicks} clicks</Text>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <EmailButton href={props.analyticsUrl}>View full analytics</EmailButton>
      <Text style={{ ...emailStyles.mutedText, fontSize: "12px", margin: "8px 0 0" }}>
        <Link href={props.settingsUrl} style={{ color: colors.muted, textDecoration: "underline" }}>Manage digest settings</Link>
      </Text>
    </EmailLayout>
  );
}
