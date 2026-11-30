import { Body, Container, Head, Heading, Hr, Html, Link, Preview, Section, Text } from '@react-email/components';
import type { CSSProperties } from 'react';
import { BRAND_NAME } from '../branding';

export interface InAppNotificationEmailProps {
  title: string;
  body: string;
  type?: string;
  organizationName?: string;
  linkUrl?: string;
  preferencesUrl?: string;
}

type StatusTone = 'critical' | 'warning' | 'neutral';

const CRITICAL_TYPE = /(?:^|[._])(failed|alert|rejected)(?:$|[._])/;
const WARNING_TYPE = /(?:^|[._])(interruption|requested)(?:$|[._])/;

const ACCENT_BORDER_TOP: Record<StatusTone, string> = {
  critical: '3px solid #dc2626',
  warning: '3px solid #d97706',
  neutral: '1px solid #e5e7eb',
};

function statusTone(type?: string): StatusTone {
  if (!type) return 'neutral';
  if (CRITICAL_TYPE.test(type)) return 'critical';
  if (WARNING_TYPE.test(type)) return 'warning';
  return 'neutral';
}

const styles = {
  body: {
    backgroundColor: '#f6f7f9',
    color: '#111827',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    margin: 0,
    padding: '32px 16px',
  },
  container: {
    maxWidth: '560px',
    margin: '0 auto',
    backgroundColor: '#ffffff',
    border: '1px solid #e5e7eb',
    borderRadius: '8px',
    padding: '28px 32px',
  },
  header: {
    fontSize: '12px',
    lineHeight: '16px',
    fontWeight: 600,
    color: '#6b7280',
    letterSpacing: '0.02em',
    margin: '0 0 16px',
  },
  heading: {
    fontSize: '19px',
    lineHeight: '26px',
    fontWeight: 600,
    color: '#111827',
    margin: '0 0 12px',
  },
  text: {
    fontSize: '15px',
    lineHeight: '24px',
    color: '#374151',
    margin: 0,
    whiteSpace: 'pre-line',
  },
  ctaSection: {
    marginTop: '20px',
  },
  button: {
    backgroundColor: '#5A4CFF',
    color: '#ffffff',
    padding: '10px 18px',
    borderRadius: '6px',
    fontWeight: 600,
    fontSize: '14px',
    lineHeight: '20px',
    display: 'inline-block',
    textDecoration: 'none',
  },
  fallbackUrl: {
    fontSize: '12px',
    lineHeight: '18px',
    color: '#6b7280',
    margin: '12px 0 0',
    wordBreak: 'break-all',
  },
  fallbackLink: {
    color: '#6b7280',
    textDecoration: 'underline',
  },
  hr: {
    borderColor: '#e5e7eb',
    margin: '24px 0 16px',
  },
  footer: {
    fontSize: '12px',
    lineHeight: '18px',
    color: '#6b7280',
    margin: 0,
  },
  footerLink: {
    color: '#4b5563',
    textDecoration: 'underline',
  },
} satisfies Record<string, CSSProperties>;

export function InAppNotificationEmail({
  title,
  body,
  type,
  organizationName,
  linkUrl,
  preferencesUrl,
}: InAppNotificationEmailProps) {
  const tone = statusTone(type);
  const headerLabel = organizationName ? `${BRAND_NAME} · ${organizationName}` : BRAND_NAME;

  return (
    <Html>
      <Head>
        <title>{`${title} — ${BRAND_NAME}`}</title>
      </Head>
      <Preview>{body}</Preview>

      <Body style={styles.body}>
        <Container style={{ ...styles.container, borderTop: ACCENT_BORDER_TOP[tone] }}>
          <Text style={styles.header}>{headerLabel}</Text>

          <Heading style={styles.heading}>{title}</Heading>

          <Text style={styles.text}>{body}</Text>

          {linkUrl ? (
            <Section style={styles.ctaSection}>
              <Link href={linkUrl} style={styles.button}>
                Open in {BRAND_NAME}
              </Link>
              <Text style={styles.fallbackUrl} data-skip-in-text={true}>
                Or copy link:{' '}
                <Link href={linkUrl} style={styles.fallbackLink}>
                  {linkUrl}
                </Link>
              </Text>
            </Section>
          ) : null}

          <Hr style={styles.hr} />

          <Text style={styles.footer}>
            You're receiving this notification email from {BRAND_NAME}.
            {preferencesUrl ? (
              <>
                {' '}
                <Link href={preferencesUrl} style={styles.footerLink}>
                  Manage notification preferences
                </Link>
                .
              </>
            ) : null}
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

export default function InAppNotificationEmailPreview() {
  return (
    <InAppNotificationEmail
      title="New provisioning request awaiting approval"
      body="A provisioning request is awaiting your approval."
      type="provision.approval.requested"
      organizationName="Acme Corp"
      linkUrl="https://example.com/plugins/operator-hub/provision-approvals"
      preferencesUrl="https://example.com/account/notifications"
    />
  );
}
