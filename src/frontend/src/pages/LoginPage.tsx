import { Center, Stack, Text, Paper, Title } from '@mantine/core'
import { useSearchParams } from 'react-router-dom'
import LoginOptions from '@/components/auth/LoginOptions'

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  authentik_failed: 'Sign in failed. Please try again.',
  auth_failed: 'Authentication failed. Please try again.',
  no_code: 'Authorization code was not received.',
  invalid_state: 'Security verification failed. Please try again.',
}

function formatError(error: string | null): string {
  if (!error) return ''
  return AUTH_ERROR_MESSAGES[error] || 'An error occurred during sign in.'
}

export default function LoginPage() {
  const [searchParams] = useSearchParams()
  const error = searchParams.get('error')
  const errorMessage = formatError(error)

  return (
    <Center mih="calc(100dvh - 140px)">
      <Paper withBorder shadow="sm" p={{ base: 'md', sm: 'xl' }} radius="md" w="100%" maw={420}>
        <Stack align="center" gap="lg">
          <Stack gap={4} align="center">
            <Title order={1} size="h3">NoLift</Title>
            <Text size="sm" c="dimmed" ta="center">
              Sign in or create an account to access your training workspace.
            </Text>
          </Stack>

          {errorMessage && (
            <Text c="red" size="sm" ta="center">
              {errorMessage}
            </Text>
          )}

          <LoginOptions />

          <Text size="xs" c="dimmed" ta="center">
            Register with a username and password, or continue with Discord through Sign in.
            Personal training records remain private unless you publish a profile.
          </Text>
        </Stack>
      </Paper>
    </Center>
  )
}
