import { Redirect } from 'expo-router'

export default function MaxesRedirectScreen() {
  return <Redirect href="/analysis?type=maxes" />
}