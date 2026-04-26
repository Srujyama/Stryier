/**
 * /changelog — append-only public log of what shipped, when.
 *
 * Voice rules:
 *  - Past tense. Active voice. One bullet per change.
 *  - No "we are excited to announce" preambles.
 *  - No internal subsystem names. No file paths.
 *  - "Shipped." not "released." not "rolled out."
 *  - When there is nothing to say, leave the page short. A sparse changelog
 *    is more honest than a padded one.
 *
 * Newest entry FIRST. Add new entries by prepending.
 */

export const meta = {
  title: 'Changelog — Stryda',
  description:
    'What shipped, in reverse chronological order. Append-only.',
} as const;

export const hero = {
  eyebrow: 'Changelog',
  headline: 'What shipped, when.',
  sub:
    'Append-only. Newest first.',
} as const;

export type Tag = 'launch' | 'feature' | 'fix' | 'security' | 'docs';

export type Entry = {
  date: string;       // YYYY-MM-DD, set on the day it ships
  title: string;      // one short sentence with a period
  tag: Tag;
  body: string[];     // 1–3 short paragraphs OR bullets-as-strings
};

/**
 * Keep entries terse. If a single entry needs more than three bullets,
 * split it into separate entries — granular history is easier to scan
 * than dense paragraphs.
 */
export const entries: Entry[] = [
  {
    date: '2026-04-26',
    tag: 'launch',
    title: 'Stryda is live.',
    body: [
      'Two governance calls in front of every tool an agent runs: ask before, record after. Allow, deny, or escalate.',
      'Every decision lands in a tamper-evident chain and ships back with a signed receipt your auditor can verify offline.',
      'Three plans — Starter, Governance, Compliance — all metered on actions per month, all annual or monthly.',
    ],
  },
];
