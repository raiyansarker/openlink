import { Heading, Section, Text } from "@react-email/components";
import { DetailRow, DetailTable, EmailButton, EmailHeading, EmailLayout, emailStyles, type EmailLayoutProps } from "../src/email-ui";

export type WeeklyAnalyticsDigestEmailProps = Pick<EmailLayoutProps, "baseUrl" | "logoUrl"> & {
  workspaceName: string;
  period: string;
  clicks: string;
  previousClicks: string;
  comparison: string;
  peakSummary: string;
  dailyTrend: string;
  earlyWeek: string;
  lateWeek: string;
  topLinks: { title: string; clicks: string }[];
  analyticsUrl: string;
  settingsUrl: string;
};

const preview: WeeklyAnalyticsDigestEmailProps = {
  workspaceName: "North Studio",
  period: "December 7–13, 2026",
  clicks: "128",
  previousClicks: "96",
  comparison: "33.3% more clicks than the previous week",
  peakSummary: "Busiest day: Friday · 30 clicks",
  dailyTrend: "▃ ▅ ▆ ▄ █ ▂ ▄",
  earlyWeek: "Mon\u00A012 · Tue\u00A019 · Wed\u00A025 · Thu\u00A016",
  lateWeek: "Fri\u00A030 · Sat\u00A08 · Sun\u00A018",
  topLinks: [{ title: "Product launch", clicks: "79" }, { title: "Documentation", clicks: "49" }],
  analyticsUrl: "https://openlink.example/w/north-studio/analytics",
  settingsUrl: "https://openlink.example/settings/general?workspace=north-studio",
};

export default function WeeklyAnalyticsDigestEmail(input: WeeklyAnalyticsDigestEmailProps = preview) {
  const props = { ...preview, ...input };
  return (
    <EmailLayout baseUrl={props.baseUrl} logoUrl={props.logoUrl} preview={`Weekly analytics for ${props.workspaceName}`}>
      <EmailHeading eyebrow="Weekly analytics">{props.workspaceName}</EmailHeading>
      <Text style={emailStyles.text}>{props.period} (UTC)</Text>
      <DetailTable>
        <DetailRow label="Clicks" value={props.clicks} />
        <DetailRow label="Previous week" value={props.previousClicks} />
      </DetailTable>
      <Text style={emailStyles.mutedText}>{props.comparison}</Text>
      <Heading as="h2" style={{ fontSize: "18px", margin: "24px 0 8px" }}>Daily click trend</Heading>
      <Section style={{ backgroundColor: "#f3f4f6", borderRadius: "8px", padding: "14px 16px" }}>
        <Text style={{ ...emailStyles.mutedText, margin: 0 }}>Monday to Sunday</Text>
        <Text aria-hidden="true" style={{ fontFamily: "monospace", fontSize: "26px", lineHeight: "40px", margin: "4px 0", color: "#cc4209", whiteSpace: "nowrap" }}>
          {props.dailyTrend}
        </Text>
        <Text style={{ ...emailStyles.text, fontSize: "13px", margin: "8px 0 0" }}>
          {props.earlyWeek}<br />{props.lateWeek}
        </Text>
        <Text style={{ ...emailStyles.mutedText, margin: "8px 0 0" }}>{props.peakSummary}</Text>
      </Section>
      <Heading as="h2" style={{ fontSize: "18px", margin: "24px 0 8px" }}>Top links by clicks</Heading>
      <DetailTable>
        {props.topLinks.map((link, index) => <DetailRow key={index} label={link.title} value={link.clicks} />)}
      </DetailTable>
      <EmailButton href={props.analyticsUrl}>View analytics</EmailButton>
      <Text style={emailStyles.mutedText}>
        <a href={props.settingsUrl}>Manage weekly digest settings</a>
      </Text>
    </EmailLayout>
  );
}
