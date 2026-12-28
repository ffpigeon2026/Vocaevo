import { cloudflareChallengeAdapter } from './cloudflare';
import type { ChallengeAdapter, ChallengeInput } from './types';

// Additional anti-bot challenge adapters (e.g. DataDome, Akamai) can be added
// here; the fetch pipeline only needs to know the generic interface.
const CHALLENGE_ADAPTERS: readonly ChallengeAdapter[] = [cloudflareChallengeAdapter];

export function findChallengeAdapter(input: ChallengeInput): ChallengeAdapter | null {
  return CHALLENGE_ADAPTERS.find((adapter) => adapter.matches(input)) ?? null;
}
