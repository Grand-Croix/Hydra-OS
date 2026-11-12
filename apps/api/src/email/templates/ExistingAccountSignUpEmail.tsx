import { Body, Container, Heading, Hr, Html, Link, Text } from '@react-email/components';
import { BRAND_NAME } from '../branding';

interface ExistingAccountSignUpEmailProps {
  baseUrl: string;
  firstName: string;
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
  buttonWrapper: {
    marginTop: '24px',
    textAlign: 'center' as const,
  },
  button: {
    backgroundColor: '#5A4CFF',
    color: 'white',
    padding: '8px 24px',
    borderRadius: '8px',
    fontWeight: 'bold',
    fontSize: '12px',
    display: 'inline-block',
    textDecoration: 'none',
    width: '200px',
  },
  buttonSpacer: {
    marginTop: '8px',
  },
  hr: {
    margin: '24px 0',
  },
  signature: {
    color: '',
    fontSize: '12px',
    fontWeight: 'bold',
  },
};

export function ExistingAccountSignUpEmail({ baseUrl, firstName }: ExistingAccountSignUpEmailProps) {
  return (
    <Html>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <div>
            <Heading style={styles.heading}>You already have an account</Heading>

            <Text style={styles.text}>Hello {firstName}</Text>

            <Text style={styles.text}>
              Someone just tried to create a {BRAND_NAME} account with this email address. You already have one, so no
              new account was created and your account has not changed.
            </Text>

            <div style={styles.buttonWrapper}>
              <Link href={`${baseUrl}/auth/login`} style={styles.button}>
                Sign in
              </Link>
              <div style={styles.buttonSpacer}>
                <Link href={`${baseUrl}/auth/forgot-password`} style={styles.button}>
                  Reset password
                </Link>
              </div>
            </div>

            <Hr style={styles.hr} />

            <Text style={styles.text}>If this wasn’t you, you can ignore this email.</Text>

            <Text style={styles.signature}>The {BRAND_NAME} Team</Text>
          </div>
        </Container>
      </Body>
    </Html>
  );
}

export default function ExistingAccountSignUpEmailPreview() {
  return <ExistingAccountSignUpEmail baseUrl="https://example.com" firstName="Alex" />;
}
