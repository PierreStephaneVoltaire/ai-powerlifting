// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const DOMAINS = ['about', 'auth', 'biometrics', 'landing', 'more', 'profiles', 'sessions', 'templates'];

const tripwire = [
  { group: ['@/views/*', '@/views/**'], message: 'src/views/ was removed; code lives in src/domains/, src/components/, src/lib/, src/api/.' },
  { group: ['@/session/*', '@/session/**'], message: 'src/session/ moved to src/domains/auth/.' },
  { group: ['@/api/profiles'], message: 'The profiles API client moved to @/domains/profiles/profiles.' },
];

const appBoundary = { group: ['@/app/*', '@/app/**'], message: 'src/app is the composition root; non-route code must not import from it.' };

const domainFree = { group: ['@/domains/*', '@/domains/**'], message: 'Transport (src/api) and helpers (src/lib) must not depend on domains.' };

const crossDomain = (own) =>
  DOMAINS.filter((other) => other !== own).map((other) => ({
    group: [`@/domains/${other}/**`],
    message: `Import the ${other} domain through its public entry (barrel) only: @/domains/${other}.`,
  }));

const restricted = (patterns) => ({ rules: { 'no-restricted-imports': ['error', { patterns }] } });

module.exports = defineConfig([
  expoConfig,
  { ignores: ['dist/*'] },
  { files: ['src/**/*.{ts,tsx}'], ...restricted(tripwire) },
  ...DOMAINS.map((domain) => ({
    files: [`src/domains/${domain}/**/*.{ts,tsx}`],
    ...restricted([...tripwire, appBoundary, ...crossDomain(domain)]),
  })),
  { files: ['src/api/**/*.{ts,tsx}', 'src/lib/**/*.{ts,tsx}'], ...restricted([...tripwire, domainFree]) },
  { files: ['src/components/**/*.{ts,tsx}'], ...restricted([...tripwire, appBoundary]) },
  { files: ['src/app/**/*.{ts,tsx}'], ...restricted(tripwire) },
]);
