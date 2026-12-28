export type ChallengeInput = {
  url: URL;
  status: number;
  headers: Headers;
  html: string;
};

export type ChallengeSolveResult =
  | { ok: true; html: string }
  | { ok: false; reason: string };

export interface ChallengeAdapter {
  /** Stable identifier used in diagnostics. */
  readonly id: string;
  /** Human-readable name used in user-facing error messages. */
  readonly label: string;
  /** Whether this response is the anti-bot challenge this adapter handles. */
  matches(input: ChallengeInput): boolean;
  /** Try to get the real page HTML past the challenge. */
  solve(url: URL): Promise<ChallengeSolveResult>;
}
