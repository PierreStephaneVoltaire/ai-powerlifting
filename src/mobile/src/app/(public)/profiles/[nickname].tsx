import { Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { PublicProfileView } from '@/features/profiles/public-profile-view'
import { t } from '@/i18n/strings'

export default function PublicProfileRoute() {
  const { nickname } = useLocalSearchParams<{ nickname: string }>()
  const [title, setTitle] = useState<string | null>(null)

  return (
    <>
      <Stack.Screen options={{ title: title ?? t('nav.profile') }} />
      <PublicProfileView key={nickname} nickname={nickname} onTitleChange={setTitle} />
    </>
  )
}