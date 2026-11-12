import { Body, Container, Heading, Hr, Html, Text } from '@react-email/components';
import { BRAND_NAME } from '../branding';

interface SignUpCodeEmailProps {
  code: string;
  expirationDate: string;
}

const styles = {
  body: {
    backgroundColor: 'white',
    color: 'black',
    fontFamily: 'sans-serif',
  },
  container: {
    padding: '32px',
  },
  heading: {
    fontSize: '30px',
    fontWeight: 'bold',
    marginBottom: '16px',
  },
  text: {
    marginBottom: '8px',
  },
  code: {
    fontSize: '36px',
    fontWeight: 'bold',
    color: '#5A4CFF',
    textAlign: 'center' as const,
    padding: '16px',
    margin: '24px 0',
    backgroundColor: '#f0f0f0',
    borderRadius: '8px',
  },
  hr: {
    margin: '24px 0',
  },
  signature: {
    color: '',
    fontSize: '20px',
    fontWeight: 'bold',
  },
};

export function SignUpCodeEmail({ code, expirationDate }: SignUpCodeEmailProps) {
  return (
    <Html>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <div>
            <Heading style={styles.heading}>Your sign-up code 🔐</Heading>

            <Text style={styles.text}>Hello,</Text>

            <Text style={styles.text}>Use this code to finish creating your {BRAND_NAME} account:</Text>

            <div style={styles.code}>{code}</div>

            <Text style={styles.text}>
              This code will expire on {expirationDate}. If you didn't request this code, please ignore this email.
            </Text>

            <Hr style={styles.hr} />

            <Text style={styles.text}>
              For security reasons, never share this code with anyone. The {BRAND_NAME} team will never ask you for it.
            </Text>

            <Text style={styles.text}>
              If you're having trouble logging in or have any questions, please don't hesitate to contact our support
              team.
            </Text>

            <Text style={styles.signature}>- The {BRAND_NAME} Team</Text>
          </div>
        </Container>
      </Body>
    </Html>
  );
}

export default function SignUpCodeEmailPreview() {
  return <SignUpCodeEmail code="123456" expirationDate="June 15, 2023 at 3:45 PM UTC" />;
}
