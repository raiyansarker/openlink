import { Column, Heading, Row, Section, Text } from "@react-email/components";
import { DetailRow, DetailTable, EmailButton, EmailHeading, EmailLayout, emailStyles, type EmailLayoutProps } from "../src/email-ui";

export type WeeklyAnalyticsDigestEmailProps = Pick<EmailLayoutProps, "baseUrl" | "logoUrl"> & {
  workspaceName: string;
  period: string;
  clicks: string;
  previousClicks: string;
  comparison: string;
  peakSummary: string;
  dailyClicks: { day: string; clicks: string; bar: string }[];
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
  dailyClicks: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, index) => {
    const counts = [12, 19, 25, 16, 30, 8, 18];
    const segments = Math.floor(counts[index] / 3);
    return { day, clicks: String(counts[index]), bar: "█".repeat(segments) };
  }),
  topLinks: [{ title: "Product launch", clicks: "79" }, { title: "Documentation", clicks: "49" }],
  analyticsUrl: "https://openlink.example/w/north-studio/analytics",
  settingsUrl: "https://openlink.example/settings/general?workspace=north-studio",
};

export default function WeeklyAnalyticsDigestEmail(props: WeeklyAnalyticsDigestEmailProps = preview) {
  return (
    <EmailLayout baseUrl={props.baseUrl} logoUrl={props.logoUrl} preview={`Weekly analytics for ${props.workspaceName}`}>
      <EmailHeading eyebrow="Weekly analytics">{props.workspaceName}</EmailHeading>
      <Text style={emailStyles.text}>{props.period} (UTC)</Text>
      <DetailTable>
        <DetailRow label="Clicks" value={props.clicks} />
        <DetailRow label="Previous week" value={props.previousClicks} />
      </DetailTable>
      <Text style={emailStyles.mutedText}>{props.comparison}</Text>
      <Heading as="h2" style={{ fontSize: "18px", margin: "24px 0 8px" }}>Clicks by day</Heading>
      <Text style={{ ...emailStyles.mutedText, margin: "0 0 8px" }}>{props.peakSummary}</Text>
      <Section>
        {props.dailyClicks.map(({ day, clicks, bar }) => (
          <Row key={day}>
            <Column width="22%"><Text style={{ fontSize: "13px", margin: "5px 0" }}>{day}</Text></Column>
            <Column width="53%">
              <Text aria-hidden="true" style={{ fontFamily: "monospace", fontSize: "13px", margin: "5px 0", color: "#cc4209" }}>
                {bar}
              </Text>
            </Column>
            <Column align="right" width="25%"><Text style={{ fontSize: "13px", fontWeight: "bold", margin: "5px 0" }}>{clicks}</Text></Column>
          </Row>
        ))}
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
