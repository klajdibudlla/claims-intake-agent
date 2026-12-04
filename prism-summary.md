## What your AI does

The claims desk takes a homeowner's first notice of loss. It collects the date, the address, what happened, what was damaged, and whether anyone was hurt. It reads only the policy the person signed in with, compares the facts to that policy's numbered clauses, and opens a claim file with a deductible estimate when the clauses support one. It routes the file to a fast-track desk, an adjuster, or a person, then explains the next step in plain language. It does not approve, deny, or promise payment.

## How it runs

| Agent | Starts by | Schedule | Can do |
| --- | --- | --- | --- |
| claims-intake-v1 | A signed-in homeowner sending a message to `POST /api/chat`, or an ElevenLabs voice agent calling `POST /api/tools/<tool>` | On demand, one turn at a time. No cron. | Look up the signed-in policy, extract loss facts, check coverage against the sample clauses, create a claim, route it (`fast_track`, `adjuster_review`, or `human_escalation`), and explain the next step without promising payment. A human adjuster decision on `POST /api/adjuster/claims/:id` is a separate trace with the same agent id and `metadata.actor` `human_adjuster`. |
