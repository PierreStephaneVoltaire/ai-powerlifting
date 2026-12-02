import { Button, Stack } from '@mantine/core'
import { useAuth } from '@/auth/AuthProvider'

interface LoginOptionsProps {
  compact?: boolean
}

export default function LoginOptions({ compact = false }: LoginOptionsProps) {
  const { signIn, signUp } = useAuth()
  const size = compact ? 'sm' : 'md'
  return (
    <Stack gap="xs" w="100%">
      <Button size={size} onClick={signIn} fullWidth style={{ minHeight: 44 }} data-testid="signin-authentik">
        Sign in
      </Button>
      <Button size={size} variant="default" onClick={signUp} fullWidth style={{ minHeight: 44 }} data-testid="signup-authentik">
        Create account
      </Button>
    </Stack>
  )
}
