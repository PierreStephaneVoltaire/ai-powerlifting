import { AccessGate } from '@/components/access-gate'
import { LogView } from '@/domains/log'

export default function LogScreen() {
  return (
    <AccessGate path="/log">
      <LogView />
    </AccessGate>
  )
}
