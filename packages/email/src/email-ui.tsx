import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Column,
  Section,
  Text,
} from "@react-email/components";

export const colors = {
  background: "#ffffff",
  ink: "#111827",
  muted: "#667085",
  copy: "#344054",
  border: "#e4e7ec",
  accent: "#cc4209",
  accentSoft: "#f2f4f7",
  warning: "#b54708",
  warningSoft: "#fffaeb",
} as const;

const fontFamily = "Arial, Helvetica, sans-serif";

export type EmailLayoutProps = {
  preview: string;
  children: ReactNode;
  footer?: string;
  baseUrl?: string;
  logoUrl?: string;
};

export function EmailLayout({
  preview,
  children,
  footer = "You received this message from OpenLink.",
  baseUrl = "https://openlink.example",
  logoUrl = "/logo192.png",
}: EmailLayoutProps) {
  return (
    <Html>
      <Head />
      <Preview>{preview}</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Section style={styles.header}>
            <Row>
              <Column style={styles.logoColumn}>
                <Img
                  src={logoUrl}
                  alt="OpenLink"
                  height="40"
                  width="40"
                  style={styles.logo}
                />
              </Column>
              <Column style={styles.wordmarkColumn}>
                <Text style={styles.wordmark}>OpenLink</Text>
              </Column>
            </Row>
          </Section>
          {children}
          <EmailFooter baseUrl={baseUrl}>{footer}</EmailFooter>
        </Container>
      </Body>
    </Html>
  );
}

export function EmailFooter({
  baseUrl = "https://openlink.example",
  children,
  digestSettingsUrl,
}: Pick<EmailLayoutProps, "baseUrl" | "children"> & { digestSettingsUrl?: string }) {
  return (
    <>
      <Hr style={styles.rule} />
      <Text style={styles.footer}>{children}</Text>
      <Text style={styles.footerLinks}>
        <Link href={baseUrl} style={styles.footerLink}>
          OpenLink
        </Link>
        {"  ·  "}
        <Link href={`${baseUrl}/settings`} style={styles.footerLink}>
          Account settings
        </Link>
        {digestSettingsUrl && (
          <>
            {"  ·  "}
            <Link href={digestSettingsUrl} style={styles.footerLink}>
              Manage digest settings
            </Link>
          </>
        )}
      </Text>
    </>
  );
}

export function EmailHeading({
  eyebrow,
  children,
}: {
  eyebrow?: string;
  children: ReactNode;
}) {
  return (
    <Section>
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      <Heading style={styles.heading}>{children}</Heading>
    </Section>
  );
}

export function EmailButton({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} style={styles.button}>
      {children}
    </Link>
  );
}

export function DetailRow({ label, value, isLast = false }: { label: string; value: string; isLast?: boolean }) {
  return (
    <Section style={isLast ? { ...styles.detailRow, borderBottom: "none" } : styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </Section>
  );
}

/** Detail rows in one box with slightly rounded corners. */
export function DetailTable({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(isValidElement)
  return (
    <Section style={styles.detailTable}>
      {rows.map((row, index) =>
        cloneElement(row as ReactElement<{ isLast?: boolean }>, { isLast: index === rows.length - 1 }),
      )}
    </Section>
  );
}

const styles = {
  body: {
    backgroundColor: colors.background,
    fontFamily,
    margin: "0",
    padding: "0",
  },
  container: {
    margin: "0 auto",
    maxWidth: "560px",
    padding: "64px 24px 72px",
  },
  header: {
    padding: "0 0 48px",
  },
  logo: {
    display: "block",
  },
  logoColumn: {
    width: "40px",
  },
  wordmarkColumn: {
    paddingLeft: "12px",
  },
  wordmark: {
    color: colors.ink,
    fontSize: "18px",
    fontWeight: "700",
    letterSpacing: "-0.04em",
    margin: "0",
    verticalAlign: "middle",
  },
  eyebrow: {
    color: colors.muted,
    fontSize: "12px",
    fontWeight: "700",
    letterSpacing: "0.08em",
    margin: "32px 0 10px",
    textTransform: "uppercase" as const,
  },
  heading: {
    color: colors.ink,
    fontSize: "28px",
    fontWeight: "700",
    letterSpacing: "-0.035em",
    lineHeight: "1.2",
    margin: "0 0 24px",
  },
  text: {
    color: colors.copy,
    fontSize: "16px",
    lineHeight: "1.6",
    margin: "16px 0",
  },
  mutedText: {
    color: colors.muted,
    fontSize: "14px",
    lineHeight: "1.6",
    margin: "16px 0",
  },
  button: {
    backgroundColor: colors.accent,
    borderRadius: "6px",
    color: "#ffffff",
    display: "inline-block",
    fontSize: "14px",
    fontWeight: "700",
    lineHeight: "20px",
    margin: "8px 0 16px",
    padding: "12px 18px",
    textDecoration: "none",
  },
  detailTable: {
    border: `1px solid ${colors.border}`,
    borderCollapse: "separate" as const,
    borderRadius: "8px",
    margin: "24px 0",
    overflow: "hidden",
  },
  detailRow: {
    backgroundColor: colors.accentSoft,
    borderBottom: `1px solid ${colors.border}`,
    padding: "12px 16px",
  },
  detailLabel: {
    color: colors.muted,
    display: "inline-block",
    fontSize: "13px",
    margin: "0",
    width: "34%",
  },
  detailValue: {
    color: colors.ink,
    display: "inline-block",
    fontSize: "13px",
    fontWeight: "700",
    margin: "0",
    width: "66%",
  },
  rule: {
    borderColor: colors.border,
    margin: "32px 0 16px",
  },
  footer: {
    color: colors.muted,
    fontSize: "12px",
    lineHeight: "1.5",
    margin: "0 0 8px",
  },
  footerLinks: {
    color: colors.muted,
    fontSize: "12px",
    lineHeight: "1.5",
    margin: "0",
  },
  footerLink: {
    color: colors.muted,
    textDecoration: "underline",
  },
} as const;

export const emailStyles = styles;
