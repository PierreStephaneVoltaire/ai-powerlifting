import { existsSync, readFileSync, statSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const LIB_DIR = dirname(fileURLToPath(import.meta.url))
const SRC_ROOT = resolve(LIB_DIR, '..')

const STUB_ROOT = resolve(SRC_ROOT, '__rn_test_stubs__')
const STUB_URL_PREFIX = `${pathToFileURL(STUB_ROOT).href}/`
const STUB_SPECIFIERS = new Set([
  'react-native',
  '@expo/ui',
  '@expo/ui/community/bottom-sheet',
  '@expo/ui/community/menu',
  '@expo/ui/community/segmented-control',
  'expo',
  'expo-router',
  'expo-crypto',
  'expo-localization',
  'expo-constants',
  'expo-secure-store',
  'expo-symbols',
  'expo-modules-core',
  'expo-asset',
  'expo-font',
  'expo-web-browser',
  'expo-auth-session',
  'react-native-svg',
  '@/api/http',
  '@/domains/auth',
  '@/domains/entry',
  '@/domains/glossary',
  '@/domains/settings',
  '@/ui/app-icon',
  '@/ui/surface-card',
  '@/ui/toolbar-actions',
])

const STUB_SOURCES = {
  'react-native': `
    import React from 'react'
    function element(tag, extra) {
      return function RNStub({ children, testID, accessibilityLabel, accessibilityState, value, placeholder, disabled, editable, ...rest }) {
        const props = {
          ...(testID ? { 'data-testid': testID } : {}),
          ...(accessibilityLabel ? { 'aria-label': accessibilityLabel } : {}),
          ...(accessibilityState?.selected !== undefined ? { 'data-selected': String(accessibilityState.selected) } : {}),
          ...(accessibilityState?.disabled !== undefined || disabled !== undefined ? { 'data-disabled': String(Boolean(accessibilityState?.disabled ?? disabled)) } : {}),
          ...(editable !== undefined ? { 'data-editable': String(editable) } : {}),
          ...(value !== undefined ? { 'data-value': String(value) } : {}),
          ...(placeholder !== undefined ? { 'data-placeholder': String(placeholder) } : {}),
          ...(extra || {}),
        }
        return React.createElement(tag, props, children)
      }
    }
    export const View = element('div')
    export const ScrollView = element('div', { 'data-rn': 'ScrollView' })
    export const FlatList = element('div', { 'data-rn': 'FlatList' })
    export const KeyboardAvoidingView = element('div', { 'data-rn': 'KeyboardAvoidingView' })
    export const Text = element('span')
    export const Pressable = element('button')
    export const TextInput = element('input')
    export const ActivityIndicator = element('span', { 'data-rn': 'ActivityIndicator' })
    export const Platform = { OS: 'android', select: (spec) => spec?.android ?? spec?.default }
    export const PixelRatio = { get: () => 2, getFontScale: () => 1, roundToNearestPixel: (n) => n }
    export const Dimensions = { get: () => ({ width: 412, height: 915, scale: 2, fontScale: 1 }) }
    export const AppRegistry = { registerComponent: () => {} }
    export const NativeModules = {}
    export const LogBox = { ignoreLogs: () => {}, ignoreAllLogs: () => {} }
    export const Linking = { openURL: async () => {} }
    export const Alert = { alert: () => {} }
    export const StyleSheet = {
      hairlineWidth: 1,
      create: (styles) => styles,
      flatten: (s) => (Array.isArray(s) ? Object.assign({}, ...s.filter(Boolean)) : s || {}),
    }
    export function useColorScheme() { return 'dark' }
    export function useWindowDimensions() { return { width: 412, height: 915 } }
  `,
  '@expo/ui': `
    import React from 'react'
    export const BottomSheet = ({ children, isPresented, testID }) => isPresented ? React.createElement('div', { 'data-testid': testID }, children) : null
    export const Collapsible = ({ children, testID }) => React.createElement('div', { 'data-testid': testID }, children)
    export const Host = ({ children }) => React.createElement('div', null, children)
    export const Slider = ({ testID }) => React.createElement('div', { 'data-testid': testID })
    export const Switch = ({ testID }) => React.createElement('div', { 'data-testid': testID })
  `,
  '@expo/ui/community/bottom-sheet': `
    import React from 'react'
    export const BottomSheet = ({ children, index }) => index >= 0 ? React.createElement('div', { 'data-rn': 'BottomSheet' }, children) : null
  `,
  '@expo/ui/community/menu': `
    import React from 'react'
    export const MenuView = ({ children, testID }) => React.createElement('div', { 'data-testid': testID }, children)
  `,
  '@expo/ui/community/segmented-control': `
    import React from 'react'
    export const SegmentedControl = ({ testID, values = [] }) => React.createElement('div', { 'data-testid': testID }, values.join('|'))
  `,
  'expo': `
    export function requireNativeModule() { return {} }
    export function requireOptionalNativeModule() { return null }
    export default {}
  `,
  'expo-router': `
    export const router = { push: () => {}, replace: () => {}, back: () => {}, setParams: () => {} }
    export function useRouter() { return router }
    export function useLocalSearchParams() { return {} }
    export function usePreventRemove() {}
    export const Stack = { Toolbar: ({ children }) => children || null }
    export const Color = new Proxy({}, { get: () => new Proxy({}, { get: (_t, p) => String(p) }) })
  `,
  'expo-crypto': `
    let counter = 0
    export function randomUUID() {
      counter += 1
      return 'uuid-' + counter
    }
  `,
  'expo-localization': `
    export function getLocales() { return [{ languageCode: 'en' }] }
  `,
  'expo-constants': `
    export default { expoConfig: { extra: {} } }
  `,
  'expo-secure-store': `
    export async function getItemAsync() { return null }
    export async function setItemAsync() {}
    export async function deleteItemAsync() {}
  `,
  'expo-symbols': `
    import React from 'react'
    export function SymbolView({ name }) { return React.createElement('span', { 'data-symbol': name || '' }) }
  `,
  'expo-modules-core': `
    export class EventEmitter {}
    export const Platform = { OS: 'android' }
    export function requireNativeModule() { return {} }
    export function requireOptionalNativeModule() { return null }
  `,
  'expo-asset': `
    export class Asset { static fromModule() { return { uri: '' } } }
  `,
  'expo-font': `
    export async function loadAsync() {}
    export function isLoaded() { return true }
  `,
  'expo-web-browser': `
    export function maybeCompleteAuthSession() {}
    export async function openAuthSessionAsync() { return { type: 'cancel' } }
  `,
  'expo-auth-session': `
    export function makeRedirectUri() { return 'nolift://auth' }
    export function useAuthRequest() { return [null, null, async () => null] }
    export function useAutoDiscovery() { return null }
  `,
  '@/domains/auth': `
    export function useSession() { return { session: null } }
    export async function ensureFreshAccessToken() { return null }
    export async function getAccessToken() { return null }
    export function nativeApiUrl(path) { return path }
    export async function nativeFetch() { return {} }
  `,
  '@/domains/entry': `
    export function useEntry() { return { readOnly: false, selectedAthlete: null } }
    export function getSelectedAthlete() { return null }
  `,
  '@/domains/glossary': `
    export async function fetchGlossary() { return [] }
    export function ExerciseMuscleMap() { return null }
  `,
  '@/api/http': `
    export class ApiError extends Error { constructor(status, message) { super(message); this.status = status } }
    export async function apiFetch() { return {} }
  `,
  'react-native-svg': `
    import React from 'react'
    const Svg = ({ children }) => React.createElement('svg', null, children)
    export default Svg
    export const Path = () => null
    export const G = ({ children }) => React.createElement('g', null, children)
    export const Rect = () => null
    export const Circle = () => null
    export const Text = ({ children }) => React.createElement('text', null, children)
  `,
  '@/domains/settings': `
    export function useWeightUnit() { return { unit: 'kg', setUnit: () => {} } }
  `,
  '@/ui/app-icon': `
    import React from 'react'
    export function AppIcon({ android, ios }) {
      return React.createElement('span', { 'data-icon': android || ios || '' })
    }
  `,
  '@/ui/surface-card': `
    import React from 'react'
    export function SurfaceCard({ children, testID }) {
      return React.createElement('div', { ...(testID ? { 'data-testid': testID } : {}), 'data-surface': 'card' }, children)
    }
  `,
  '@/ui/toolbar-actions': `
    import React from 'react'
    export function ToolbarButton({ label }) {
      return React.createElement('button', { 'aria-label': label }, label)
    }
  `,
}

function resolveWithExtension(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    `${basePath}.mjs`,
    resolve(basePath, 'index.ts'),
    resolve(basePath, 'index.tsx'),
    resolve(basePath, 'index.js'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate
    }
  }
  return null
}

let installed = false

export function installRnTestHooks() {
  if (installed) return
  installed = true

  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (STUB_SPECIFIERS.has(specifier)) {
        return { url: `${STUB_URL_PREFIX}${encodeURIComponent(specifier)}.mjs`, shortCircuit: true }
      }
      if (specifier.startsWith('@/')) {
        const target = resolveWithExtension(resolve(SRC_ROOT, specifier.slice(2)))
        if (target) {
          return { url: pathToFileURL(target).href, shortCircuit: true }
        }
      }
      if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
        const parentDir = dirname(fileURLToPath(context.parentURL))
        const target = resolveWithExtension(resolve(parentDir, specifier))
        if (target) {
          return { url: pathToFileURL(target).href, shortCircuit: true }
        }
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (url.startsWith(STUB_URL_PREFIX)) {
        const key = decodeURIComponent(url.slice(STUB_URL_PREFIX.length).replace(/\.mjs$/, ''))
        return {
          format: 'module',
          source: STUB_SOURCES[key] ?? 'export default {}',
          shortCircuit: true,
        }
      }
      if (url.startsWith('file:') && (url.endsWith('.tsx') || url.endsWith('.ts'))) {
        const filePath = fileURLToPath(url)
        const source = readFileSync(filePath, 'utf8')
        const transpiled = ts.transpileModule(source, {
          fileName: filePath,
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.ReactJSX,
            esModuleInterop: true,
          },
        })
        return {
          format: 'module',
          source: transpiled.outputText,
          shortCircuit: true,
        }
      }
      return nextLoad(url, context)
    },
  })
}

export function renderElement(component, props) {
  return renderToStaticMarkup(React.createElement(component, props))
}
