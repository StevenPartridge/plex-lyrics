# DJ humor audit

Retired on 2026-11-10 after listening tests: jokes disrupted the DJ's tone and were difficult to time. The runtime now uses short DJ links and occasional local time checks. This document and its candidate JSON preserve the earlier experiment; none of the humor scripts are selected for playback. The delivery notes below describe that retired implementation.

The experiment reviewed 500 candidates and retained 178, mixed with eight title/artist announcements for 186 built-in intros. All scripts were text; voices came from the browser's installed local speech service.

The candidates were drafted for this repository, including traditional setups and editorial adaptations. The full review, including rejected text and cut reasons, is in [dj-humor-audit.json](dj-humor-audit.json). The current DJ links are readable in [pip-dj-content.js](../pip-dj-content.js); they are independent of this archived candidate list.

## Editorial result

| Category | Candidates | Kept | Cut |
| --- | ---: | ---: | ---: |
| Puns | 125 | 29 | 96 |
| Dad jokes | 125 | 51 | 74 |
| Dry bad jokes | 100 | 53 | 47 |
| Riddles | 100 | 30 | 70 |
| Knock-knock exchanges | 50 | 15 | 35 |
| Total | 500 | 178 | 322 |

The brief was dry, clean humor that works aloud. Deliberate groaners can stay when the wordplay earns them; promotional copy, forced enthusiasm, nursery framing, visual spelling tricks, and repeated punchline families were cut. Riddle answers must follow from their clues. Definitions disguised as riddles, ambiguous answers, and long logic puzzles were cut. Humor quality remains an editorial judgment; stable IDs make specific entries easy to revise or remove after listening.

| Primary cut reason | Count |
| --- | ---: |
| Weak or familiar premise in the second pass | 102 |
| Childish framing | 53 |
| Repeated joke family or weaker variant | 46 |
| Trivia rather than a riddle | 35 |
| Overfamiliar treatment | 24 |
| Weak punchline | 16 |
| Corporate tone | 16 |
| Works only in writing | 12 |
| Forced wordplay | 8 |
| Mean-spirited tone | 4 |
| Ambiguous answer | 4 |
| Too long for an intro | 2 |

The retained scripts had no exact normalized duplicates. A word-bigram Jaccard scan, excluding the standard knock-knock opening, flagged no retained pair at or above 0.22. That scan supplemented the editorial pass; it could not recognize every semantic repetition. The longest retained script was 35 spoken words. The former content tests enforced a 50-word and 350-character ceiling, complete question/answer and dialogue structures, and exclusion of rejected candidates. The track announcement was composed separately from current metadata.

## Examples retained

- `p001`: “The calendar factory fired me for taking a couple of days off.”
- `p050`: “My accountant told me to follow my dreams. Then she asked whether they were deductible.”
- `d024`: “I went to an auction and accidentally scratched my nose. We own a grandfather clock now.”
- `d072`: “The wine label mentions oak, leather, and smoke. I appear to have bought a very expensive shed.”
- `b005`: “Every charging cable is either too short or a permanent feature of the floor.”
- `b025`: “The delivery photo proves my parcel has been to a door. An excellent start.”
- `r023`: “I keep a musician company by refusing to follow them. What am I?” Answer: “A metronome.”
- `k015`: “Knock knock.” / “Who's there?” / “Subtlety.” / “Subtlety who?” / “I probably should not have knocked so loudly.”

## Delivery and repetition

The built-in pool draws without replacement. Every entry plays before the pool refills, and the last entry cannot immediately repeat at the boundary. History lasts for the current PiP session. Saved song/artist text continues to override the pool.

Riddles leave 1.5 seconds between the question and answer. Knock-knock scripts use five turns, alternating two stable local voices with 180 milliseconds between lines. A second voice in the lead's language is preferred; another local language or a single-voice performance is a fallback. The selected DJ voice remains the lead, including when Random local voice chooses it. After the punchline or answer, a 600 ms beat leads into “Here's [song], by [artist].” Saved custom scripts and existing announcements retain their own endings.

Each new line advances on the browser's [utterance completion event](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisUtterance/end_event). During automatic narration, music remains paused through the whole script and track announcement. Every automatic line retains the 250 ms startup deadline, and the entire script shares a 45-second watchdog. Track changes, seeks, disable, close, errors, and late callbacks cannot leave a later punchline or stale track announcement running against another song.

Preview auditions a full random built-in script from its own shuffle pool, using the same voices, pauses, and track cue when metadata is available. It works with DJ off and leaves playing or paused music untouched. Without metadata it auditions humor alone. Every preview line allows up to five seconds for startup, with a 45-second bound for the entire script. Stop and the usual cancellation actions remove every pending line.

The packaged file allowlist excludes this audit and the rejected material. No recorded audio, voice models, remote speech service, queue access, or new host permission is added.
