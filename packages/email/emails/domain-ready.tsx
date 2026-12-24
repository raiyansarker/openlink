import { Section, Text } from "@react-email/components";
import { EmailButton, EmailHeading, EmailLayout, colors, emailStyles, type EmailLayoutProps } from "../src/email-ui";

export type DomainReadyEmailProps = Pick<EmailLayoutProps, "baseUrl" | "logoUrl"> & {
  hostname: string;
  workspaceName: string;
  workspaceUrl: string;
};

export default function DomainReadyEmail({ hostname, workspaceName, workspaceUrl, baseUrl, logoUrl }: DomainReadyEmailProps) {
  return (
    <EmailLayout
      baseUrl={baseUrl}
      logoUrl={logoUrl}
      preview="You can now share short links on your own domain."
      footer={`You received this email from OpenLink because ${hostname} was connected to your workspace, ${workspaceName}.`}
    >
      <EmailHeading eyebrow="Domains">Your domain is live</EmailHeading>
      <Text style={emailStyles.text}>
        You can now use <strong>{hostname}</strong> for short links in <strong>{workspaceName}</strong>.
      </Text>
      <Section style={{ backgroundColor: "#fff5ed", padding: "18px 20px", borderRadius: 12 }}>
        <Text style={{ margin: 0, fontSize: 13, color: colors.warning }}>Example short link</Text>
        <Text style={{ margin: 0, fontSize: 21, fontWeight: 700, overflowWrap: "anywhere" }}>
          {hostname}<strong style={{ color: colors.accent }}>/launch</strong>
        </Text>
      </Section>
      <Text style={emailStyles.text}>
        To create a link, paste your destination URL and choose <strong>{hostname}</strong> from the domain menu.
      </Text>
      <EmailButton href={workspaceUrl}>Open workspace</EmailButton>
      <Text style={emailStyles.mutedText}>Keep your DNS records in place so your links continue to work.</Text>
    </EmailLayout>
  );
}

DomainReadyEmail.PreviewProps = {
  hostname: "go.example.com",
  workspaceName: "Northstar Studio",
  workspaceUrl: "https://openlink.example/w/northstar",
  baseUrl: "https://openlink.example",
} satisfies DomainReadyEmailProps;
