import { emailFooterLmx } from "./footer";

// Transactional email for the first successful activation of a custom domain.
export const domainReadySubject = "Your custom domain is live";
export const domainReadyPreview = "You can now share short links on your own domain.";

export const domainReadyLmx = `<Style themeId="cmy0corx700dp016xedj9olnw" backgroundColor="#ffffff" backgroundXPadding="0" backgroundYPadding="0" bodyXPadding="24" bodyYPadding="32" bodyFontFamily="Arial" borderRadius="0" textBaseColor="#111827" textBaseLineHeight="140" heading1Color="#111827" heading1LetterSpacing="-1" />
<Columns gap="12" widths="10,50,40" stackOnMobile="false" verticalAlignment="middle" paddingBottom="32">
  <ColumnItem>
    <Image src="https://images.vialoops.com/cmy0cn7rv00830k190olnl1ju/cmy0coqs000dm016xufg26nb9.png" alt="" width="32" paddingTop="0" paddingBottom="0" />
  </ColumnItem>
  <ColumnItem><Paragraph fontSize="18"><Strong>OpenLink</Strong></Paragraph></ColumnItem>
  <ColumnItem><Paragraph align="right" fontSize="12"><Strong textColor="#cc4209">DOMAINS</Strong></Paragraph></ColumnItem>
</Columns>
<H1 fontSize="28" lineHeight="120" paddingTop="0" paddingBottom="12"><Strong>Your domain is live</Strong></H1>
<Paragraph fontSize="16" lineHeight="150" paddingBottom="22"><Text textColor="#344054">You can now use </Text><Strong>{data.hostname}</Strong><Text textColor="#344054"> for short links in </Text><Strong>{data.workspaceName}</Strong><Text textColor="#344054">.</Text></Paragraph>
<Section blockColor="#fff5ed" blockBorderRadius="12" paddingTop="18" paddingRight="20" paddingBottom="18" paddingLeft="20">
  <Paragraph fontSize="13" paddingBottom="6"><Strong textColor="#a43808">Example short link</Strong></Paragraph>
  <Paragraph fontSize="21" lineHeight="130"><Strong>{data.hostname}</Strong><Strong textColor="#cc4209">/launch</Strong></Paragraph>
</Section>
<Paragraph fontSize="15" lineHeight="150" paddingTop="22"><Text textColor="#344054">To create a link, paste your destination URL and choose </Text><Strong>{data.hostname}</Strong><Text textColor="#344054"> from the domain menu.</Text></Paragraph>
<Button href="{data.workspaceUrl}" align="center" bgColor="#cc4209" textColor="#ffffff" borderRadius="8" innerXPadding="22" innerYPadding="14" fontSize="15" paddingTop="24" paddingBottom="28">Open workspace</Button>
<Paragraph fontSize="13" lineHeight="150"><Text textColor="#667085">Keep your DNS records in place so your links continue to work.</Text></Paragraph>
${emailFooterLmx("{data.hostname} was connected to your workspace, {data.workspaceName}")}`;
