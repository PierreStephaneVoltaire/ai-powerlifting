# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Source layout

`src/` is domain-first. Route files live in `src/app/` (Expo Router's
file-system surface) and are the only composition root; everything else is
grouped by domain or shared layer:

```
src/
├── app/          expo-router routes only — never import non-route code from here
├── domains/      one folder per domain, owning its whole vertical slice:
│                 about, auth (session provider + login), biometrics, landing,
│                 more, profiles (views + state + API client), sessions, templates
├── components/   cross-domain / app-shell UI (the access-gating family)
├── api/          transport primitives only (env, http, media) — domain clients
│                 live in their domain
├── lib/          framework-agnostic helpers
├── i18n/         strings
└── theme/        colors
```

Import rules (enforced by `no-restricted-imports` in `eslint.config.js`):

- Domains import each other only through the owning domain's public entry
  (`@/domains/<domain>` barrel), never a deep path.
- `api/` and `lib/` never depend on `domains/`. `components/` may consume the
  shared auth barrel (the gating family needs `useSession`) but nothing else.
- Only `app/` imports from anywhere; non-route code never imports `@/app/**`.
- New domain code goes to `src/domains/<domain>/` — never into a flat bucket.

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **src/app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **example** directory and create a blank **src/app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
