import {
  Body,
  Column,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "@react-email/components";
import { barColor, barWidth } from "../src/digest-bars";
import { colors, EmailFooter, type EmailLayoutProps } from "../src/email-ui";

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
  baseUrl: "https://openlink.example",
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

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

function dailyStats(days: DailyClicks[]) {
  const peak = Math.max(0, ...days.map(({ clicks }) => clicks));
  const average = days.reduce((total, day) => total + day.clicks, 0) / 7;
  return {
    avgClicks: number.format(average),
    rows: days.map(({ day, clicks }) => ({
      day,
      value: (clicks >= 10000 ? compact : number).format(clicks),
      width: barWidth(clicks, peak),
    })),
  };
}

// Keep sending the published template's chart fields until the draft is live.
export function digestVariables(props: WeeklyAnalyticsDigestEmailProps) {
  const { dailyClicks, ...fields } = props;
  const { rows, avgClicks } = dailyStats(dailyClicks);
  const chart: Record<string, string> = {};
  for (const { day, value, width } of rows) {
    const key = day.toLowerCase();
    chart[key + "Clicks"] = value;
    chart[key + "Bar"] = String(width);
  }
  return { ...fields, avgClicks, ...chart };
}

const muted = "#475467";
const label = { color: muted, fontSize: 13, lineHeight: "18px", margin: 0 };
const detail = { ...label, fontSize: 14, lineHeight: "20px" };
const heading = { fontSize: 18, lineHeight: "23px", margin: 0 };
const metric = { ...heading, fontSize: 22, lineHeight: "28px", fontWeight: 700, marginTop: 2 };
const row = { tableLayout: "fixed" as const, width: "100%" };

export default function WeeklyAnalyticsDigestEmail(input: WeeklyAnalyticsDigestEmailProps = preview) {
  const data = { ...preview, ...input };
  const stats = dailyStats(data.dailyClicks);
  return (
    <Html>
      <Head>
        <style>{"@media(max-width:480px){.digest{padding-inline:12px!important}}"}</style>
      </Head>
      <Preview>
        {data.clicks} total clicks. {data.trend}.
      </Preview>
      <Body
        style={{
          margin: 0,
          backgroundColor: colors.background,
          fontFamily: "Arial, sans-serif",
          color: colors.ink,
        }}
      >
        <Container className="digest" style={{ maxWidth: 600, wordBreak: "break-word" }}>
          <Section style={{ padding: "32px 24px" }}>
            <Row style={{ ...row, marginBottom: 28 }}>
              <Column width="10%" style={{ boxSizing: "border-box", paddingRight: 6 }}>
                <Img src={data.logoUrl} alt="" width="32" style={{ maxWidth: "100%" }} />
              </Column>
              <Column
                width="42%"
                style={{
                  boxSizing: "border-box",
                  paddingLeft: 6,
                  fontSize: 18,
                  lineHeight: "25px",
                  fontWeight: 700,
                }}
              >
                OpenLink
              </Column>
              <Column
                width="48%"
                align="right"
                style={{ fontSize: 12, color: colors.accent, fontWeight: 700 }}
              >
                WEEKLY DIGEST
              </Column>
            </Row>
            <Heading as="h1" style={{ fontSize: 28, lineHeight: "34px", margin: "0 0 4px" }}>
              {data.workspaceName}
            </Heading>
            <Text style={{ ...detail, marginBottom: 20 }}>{data.period} · UTC</Text>
            <Section style={{ padding: 20, backgroundColor: "#fff5ed", borderRadius: 12 }}>
              <Text style={{ ...detail, color: "#a43808", fontWeight: 700 }}>Total clicks</Text>
              <Text style={{ fontSize: 40, lineHeight: "46px", margin: "4px 0", fontWeight: 700 }}>
                {data.clicks}
              </Text>
              <Text style={{ ...detail, color: colors.copy }}>{data.trend}</Text>
              <Hr style={{ borderColor: "#f2d8c6", margin: "16px 0" }} />
              <Row style={row}>
                <Column width="50%">
                  <Text style={label}>Unique visitors</Text>
                  <Text style={metric}>{data.uniqueVisitors}</Text>
                </Column>
                <Column width="50%" style={{ boxSizing: "border-box", paddingLeft: 6 }}>
                  <Text style={label}>Links clicked</Text>
                  <Text style={metric}>{data.linksClicked}</Text>
                </Column>
              </Row>
            </Section>
            <Heading as="h2" style={{ ...heading, margin: "26px 0 4px" }}>
              Clicks by day
            </Heading>
            <Text style={{ ...detail, marginBottom: 12 }}>
              {data.peakSummary} · Avg&nbsp;{stats.avgClicks}
            </Text>
            {stats.rows.map(({ day, value, width }) => (
              <Row key={day} style={{ ...row, fontSize: 14, lineHeight: "28px" }}>
                <Column width="18%" style={{ color: muted }}>
                  {day}
                </Column>
                <Column width="56%" style={{ boxSizing: "border-box", padding: "0 6px" }}>
                  {width > 0 && (
                    <Hr
                      aria-hidden="true"
                      style={{ width: `${width}%`, margin: 0, borderTop: `8px solid ${barColor(width)}` }}
                    />
                  )}
                </Column>
                <Column width="26%" align="right" style={{ fontWeight: 700 }}>
                  {value}
                </Column>
              </Row>
            ))}
            <Hr style={{ borderColor: colors.border, margin: "16px 0 20px" }} />
            <Row style={{ ...row, marginBottom: 6 }}>
              <Column width="52%">
                <Heading as="h2" style={{ ...heading, paddingBottom: 4 }}>
                  Top links
                </Heading>
              </Column>
              <Column
                width="24%"
                align="right"
                style={{ ...label, boxSizing: "border-box", paddingRight: 6 }}
              >
                Clicks
              </Column>
              <Column width="24%" align="right" style={label}>
                Share
              </Column>
            </Row>
            {data.topLinks.map(({ title, clicks, share }, i) => (
              <Row key={i} style={{ ...row, fontSize: 14, lineHeight: "20px" }}>
                <Column width="52%" style={{ boxSizing: "border-box", padding: "8px 6px 8px 0" }}>
                  {title}
                </Column>
                <Column
                  width="24%"
                  align="right"
                  valign="top"
                  style={{ paddingTop: 8, boxSizing: "border-box", fontWeight: 700, paddingRight: 6 }}
                >
                  {clicks}
                </Column>
                <Column width="24%" align="right" valign="top" style={{ paddingTop: 8, color: muted }}>
                  {share}
                </Column>
              </Row>
            ))}
            <Section style={{ paddingTop: 24, lineHeight: 0, textAlign: "center" }}>
              <Link
                href={data.analyticsUrl}
                style={{
                  display: "inline-block",
                  textDecoration: "none",
                  backgroundColor: colors.accent,
                  color: colors.background,
                  fontWeight: 700,
                  borderRadius: 8,
                  padding: "14px 22px",
                  fontSize: 15,
                  lineHeight: "15px",
                }}
              >
                View full analytics
              </Link>
            </Section>
            <EmailFooter baseUrl={data.baseUrl} digestSettingsUrl={data.settingsUrl}>
              You received this email from OpenLink because you own {data.workspaceName} and weekly digests are enabled for this workspace.
            </EmailFooter>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

WeeklyAnalyticsDigestEmail.PreviewProps = preview;
