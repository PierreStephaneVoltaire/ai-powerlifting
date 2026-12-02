import { Navigate } from 'react-router'

export default function ListPage() {
  return <Navigate to="/sessions?view=Compact" replace />
}
