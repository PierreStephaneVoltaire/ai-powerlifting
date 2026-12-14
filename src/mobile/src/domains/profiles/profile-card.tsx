import { Image } from 'expo-image'
import { Link } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { PublicProfile } from '@/domains/profiles/profiles'
import { resolveMediaUrl } from '@/api/media'
import { t } from '@/i18n/strings'
import { useThemeColors, type ThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { SurfaceCard } from '@/ui/surface-card'

export function profileInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'U'
  return parts
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('')
}

interface ProfileAvatarProps {
  name: string
  avatarUrl: string | null
  size: number
}

export function ProfileAvatar({ name, avatarUrl, size }: ProfileAvatarProps) {
  const colors = useThemeColors()
  const [failed, setFailed] = useState(false)
  const uri = resolveMediaUrl(avatarUrl)

  if (!uri || failed) {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.accentBlueDim,
        }}
      >
        <Text style={{ color: colors.accent, fontWeight: '700', fontSize: Math.round(size * 0.36) }}>
          {profileInitials(name)}
        </Text>
      </View>
    )
  }

  return (
    <Image
      source={{ uri }}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.bgElevated,
      }}
      onError={() => setFailed(true)}
    />
  )
}

export function TagPill({ label, colors }: { label: string; colors: ThemeColors }) {
  return (
    <View
      style={{
        backgroundColor: colors.accentBlueDim,
        borderRadius: 999,
        paddingHorizontal: 8,
        paddingVertical: 3,
      }}
    >
      <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </View>
  )
}

export function VisibilityPill({ value, colors }: { value: string; colors: ThemeColors }) {
  return (
    <View
      style={{
        backgroundColor: colors.bgElevated,
        borderRadius: 999,
        paddingHorizontal: 8,
        paddingVertical: 3,
      }}
    >
      <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}>{value}</Text>
    </View>
  )
}

export function federationSummaryLine(
  federation: string | null | undefined,
  practicingFor: string | null | undefined,
  weightClass: number | null | undefined,
): string {
  const labels = String(federation || '')
    .split('+')
    .map(value => value.trim())
    .filter(Boolean)
  const unique = [...new Set(labels)]
  if (practicingFor && !unique.some(value => value.toLowerCase() === practicingFor.toLowerCase())) {
    unique.push(practicingFor)
  }
  return `${unique.join(' + ') || t('profiles.federationUnset')} - ${weightClass || '--'} kg`
}

export function ProfileCard({ profile }: { profile: PublicProfile }) {
  const colors = useThemeColors()
  const showFederationLine = Boolean(profile.federation || profile.weight_class_kg)

  return (
    <Link href={`/profiles/${encodeURIComponent(profile.nickname)}`} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${profile.display_name} @${profile.nickname}`}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
      >
        <SurfaceCard style={{ gap: 10, padding: 12 }}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <ProfileAvatar name={profile.display_name} avatarUrl={profile.avatar_url} size={48} />
          <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '600' }}>
              {profile.display_name}
            </Text>
            <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 12 }}>
              @{profile.nickname}
            </Text>
          </View>
          <AppIcon ios="chevron.right" android="chevron_right" size={16} color={colors.textMuted} />
        </View>
        {profile.bio ? (
          <Text numberOfLines={3} style={{ color: colors.textSecondary, fontSize: 13 }}>
            {profile.bio}
          </Text>
        ) : null}
        {showFederationLine ? (
          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
            {`${profile.federation || t('profiles.federationUnset')} - ${profile.weight_class_kg ?? '--'} kg`}
          </Text>
        ) : null}
        {profile.tags.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
            {profile.tags.map(tag => (
              <TagPill key={tag} label={tag} colors={colors} />
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row' }}>
          <VisibilityPill value={profile.profile_visibility} colors={colors} />
        </View>
        <Link.Preview style={{ width: 320, height: 220 }}>
          <View
            style={{
              flex: 1,
              gap: 8,
              padding: 16,
              borderRadius: 16,
              borderCurve: 'continuous',
              backgroundColor: colors.bgSurface,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <ProfileAvatar name={profile.display_name} avatarUrl={profile.avatar_url} size={44} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
                  {profile.display_name}
                </Text>
                <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 12 }}>
                  @{profile.nickname}
                </Text>
              </View>
            </View>
            {profile.bio ? (
              <Text numberOfLines={4} style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 18 }}>
                {profile.bio}
              </Text>
            ) : null}
            {showFederationLine ? (
              <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 12 }}>
                {`${profile.federation || t('profiles.federationUnset')} - ${profile.weight_class_kg ?? '--'} kg`}
              </Text>
            ) : null}
            {profile.tags.length > 0 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                {profile.tags.slice(0, 6).map(tag => (
                  <TagPill key={tag} label={tag} colors={colors} />
                ))}
              </View>
            ) : null}
          </View>
        </Link.Preview>
        </SurfaceCard>
      </Pressable>
    </Link>
  )
}