import { emailFooterLmx } from "./footer";
import { barWidths, barColor } from "../src/digest-bars";

// Loops only accepts literal divider widths. Select one divider per day
// using scalar fields because conditions inside For cannot read the row.
const dayBars = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
  .flatMap((day) =>
    barWidths.map((width) => {
      const content =
        width === 0
          ? '<Paragraph fontSize="14" lineHeight="200">\u00a0</Paragraph>'
          : `<Divider width="${width}" align="left" borderWidth="8" color="${barColor(width)}" paddingTop="10" paddingBottom="10" />`;
      return `    <Section if="{data.${day}Bar}" ifOperation="equal" ifValue="${width}">
      ${content}
    </Section>
`;
    }),
  )
  .join("");

export const weeklyDigestLmx = `<Style themeId="cmy0corx700dp016xedj9olnw" backgroundColor="#ffffff" backgroundXPadding="0" backgroundYPadding="0" bodyXPadding="24" bodyYPadding="32" bodyFontFamily="Arial" borderRadius="0" dividerColor="#e4e7ec" textBaseColor="#111827" textLinkColor="#475467" textBaseLineHeight="140" heading1Color="#111827" heading1LetterSpacing="-1" heading2Color="#111827" />
<Columns gap="12" widths="10,42,48" stackOnMobile="false" verticalAlignment="middle" paddingBottom="28">
  <ColumnItem>
    <Image src="https://images.vialoops.com/cmy0cn7rv00830k190olnl1ju/cmy0coqs000dm016xufg26nb9.png" dynamicSrc="{data.logoUrl}" alt="" width="32" paddingTop="0" paddingBottom="0" />
  </ColumnItem>
  <ColumnItem><Paragraph fontSize="18"><Strong>OpenLink</Strong></Paragraph></ColumnItem>
  <ColumnItem><Paragraph align="right" fontSize="12"><Strong textColor="#cc4209">WEEKLY DIGEST</Strong></Paragraph></ColumnItem>
</Columns>
<H1 fontSize="28" lineHeight="120" paddingTop="0" paddingBottom="4"><Strong>{data.workspaceName}</Strong></H1>
<Paragraph fontSize="14" paddingBottom="20"><Text textColor="#475467">{data.period} · UTC</Text></Paragraph>
<Section blockColor="#fff5ed" blockBorderRadius="12" paddingTop="20" paddingRight="20" paddingBottom="20" paddingLeft="20">
  <Paragraph fontSize="14"><Strong textColor="#a43808">Total clicks</Strong></Paragraph>
  <Paragraph fontSize="40" lineHeight="115" paddingTop="4" paddingBottom="4"><Strong>{data.clicks}</Strong></Paragraph>
  <Paragraph fontSize="14"><Text textColor="#344054">{data.trend}</Text></Paragraph>
  <Divider width="100" color="#f2d8c6" paddingTop="16" paddingBottom="16" />
  <Columns gap="12" widths="50,50" stackOnMobile="false">
    <ColumnItem>
      <Paragraph fontSize="13"><Text textColor="#475467">Unique visitors</Text></Paragraph>
      <Paragraph fontSize="22" lineHeight="125" paddingTop="2"><Strong>{data.uniqueVisitors}</Strong></Paragraph>
    </ColumnItem>
    <ColumnItem>
      <Paragraph fontSize="13"><Text textColor="#475467">Links clicked</Text></Paragraph>
      <Paragraph fontSize="22" lineHeight="125" paddingTop="2"><Strong>{data.linksClicked}</Strong></Paragraph>
    </ColumnItem>
  </Columns>
</Section>
<H2 fontSize="18" paddingTop="26" paddingBottom="4"><Strong>Clicks by day</Strong></H2>
<Paragraph fontSize="14" paddingBottom="12"><Text textColor="#475467">{data.peakSummary} · Avg {data.avgClicks}</Text></Paragraph>
  <Columns gap="12" widths="18,56,26" stackOnMobile="false" verticalAlignment="top">
  <ColumnItem>
    <Paragraph fontSize="14" lineHeight="200"><Text textColor="#475467">Mon<Br />Tue<Br />Wed<Br />Thu<Br />Fri<Br />Sat<Br />Sun</Text></Paragraph>
  </ColumnItem>
  <ColumnItem>
${dayBars}  </ColumnItem>
  <ColumnItem>
    <Paragraph fontSize="14" align="right" lineHeight="200"><Strong>{data.monClicks}<Br />{data.tueClicks}<Br />{data.wedClicks}<Br />{data.thuClicks}<Br />{data.friClicks}<Br />{data.satClicks}<Br />{data.sunClicks}</Strong></Paragraph>
  </ColumnItem>
</Columns>
<Divider width="100" paddingTop="16" paddingBottom="20" />
<Columns gap="12" widths="52,24,24" stackOnMobile="false" verticalAlignment="middle" paddingBottom="6">
  <ColumnItem><H2 fontSize="18" paddingTop="0"><Strong>Top links</Strong></H2></ColumnItem>
  <ColumnItem><Paragraph fontSize="13" align="right"><Text textColor="#475467">Clicks</Text></Paragraph></ColumnItem>
  <ColumnItem><Paragraph fontSize="13" align="right"><Text textColor="#475467">Share</Text></Paragraph></ColumnItem>
</Columns>
<For variable="{data.topLinks}">
  <Columns gap="12" widths="52,24,24" stackOnMobile="false" paddingTop="8" paddingBottom="8">
    <ColumnItem><Paragraph fontSize="14">{data.topLinks[].title}</Paragraph></ColumnItem>
    <ColumnItem><Paragraph fontSize="14" align="right"><Strong>{data.topLinks[].clicks}</Strong></Paragraph></ColumnItem>
    <ColumnItem><Paragraph fontSize="14" align="right"><Text textColor="#475467">{data.topLinks[].share}</Text></Paragraph></ColumnItem>
  </Columns>
</For>
<Button href="{data.analyticsUrl}" align="center" bgColor="#cc4209" textColor="#ffffff" borderRadius="8" innerXPadding="22" innerYPadding="14" fontSize="15" paddingTop="24" paddingBottom="0">View full analytics</Button>
${emailFooterLmx(
  "you own {data.workspaceName} and weekly digests are enabled for this workspace",
  '<Link href="{data.settingsUrl}"><Underline>Manage digest settings</Underline></Link>',
)}`;
