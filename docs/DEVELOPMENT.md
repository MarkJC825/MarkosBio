# Development guide

## Requirements
- Node.js 20 or newer
- npm
- Supabase project for authentication and persistent application data

## Local setup
1. Copy .env.example to .env.local.
2. Add the Supabase project URL and public anon key after the Supabase project is provisioned.
3. Install dependencies with npm install.
4. Start the app with npm run dev.

## Environment variables
- NEXT_PUBLIC_SUPABASE_URL: Supabase project URL.
- NEXT_PUBLIC_SUPABASE_ANON_KEY: browser-safe Supabase anon/publishable key.
- SUPABASE_SERVICE_ROLE_KEY: server-only administrative key. Never prefix with NEXT_PUBLIC.
- SCIENTIFIC_COMPUTE_API_URL and SCIENTIFIC_COMPUTE_API_KEY: optional server-to-server compute service credentials.

## Database
Apply SQL migrations in order using the Supabase migration workflow. Review policies and test them with at least two organisations and users before onboarding real data.

## Quality gates
Before production: TypeScript check, lint, build, RLS integration tests, dependency scanning, backup/restore test, upload validation, and access-control review.
