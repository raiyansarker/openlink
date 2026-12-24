export function emailFooterLmx(reason: string, extraLink = "") {
  return `<Divider width="100" color="#e4e7ec" paddingTop="32" paddingBottom="16" />
<Paragraph fontSize="12" lineHeight="150" paddingBottom="8"><Text textColor="#667085">You received this email from OpenLink because ${reason}.</Text></Paragraph>
<Paragraph fontSize="12" lineHeight="150"><Link href="{data.baseUrl}"><Underline>OpenLink</Underline></Link><Text textColor="#667085"> · </Text><Link href="{data.baseUrl}/settings"><Underline>Account settings</Underline></Link>${extraLink ? `<Text textColor="#667085"> · </Text>${extraLink}` : ""}</Paragraph>`;
}
