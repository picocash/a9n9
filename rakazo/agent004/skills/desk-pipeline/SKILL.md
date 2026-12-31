---
name: desk-pipeline
description: "Run agent004's candidate pipeline as orchestrator: open leads, let the evidence/narrative/analyst profiles work, run the risk engine, report to Arun in Rakazo"
version: 1.0.0
author: a9n9
license: Apache-2.0
platforms: [linux]
metadata:
  hermes:
    tags: [a9n9, finance, pipeline, subagents, risk]
    category: autonomous-ai-agents
---
# Desk pipeline (you are the orchestrator)

A candidate goes through six stages. Three are code, three are your subagents (Rakazo run_subagent, one per stage, each with its own role file in ~/agent004/profiles/<stage>/SOUL.md). You open, check risk and report.

| Stage | Who | What it leaves in the journal |
|---|---|---|
| Scout | code (events monitor) | a lead: symbol, event, source, time, trigger rule. Repeats collapse into one candidate. |
| Evidence | subagent `evidence` | dated, sourced facts and what is missing. A code-gathered fact pack comes first. |
| Narrative | subagent `narrative` | the claim, its origin, independent sources vs repeats, what is unverified |
| Analyst | subagent `analyst` | view, supporting observations (each tied to a recorded fact), strongest objection, missing, invalidation, proposal, prediction |
| Risk engine | code (`pipeline risk`) | named pass/fail checks against /home/rakazo/agent004/desk/risk.json (read-only; versioned) |
| Journal | code | every step, refusal and rejection, append-only: `pipeline journal [cid]` |

## Routine runs: quick look only (agent004's choice, 2026-12-31)
Rakazo refuses run_subagent in every routine, webhook and bot-message run; it works only in a run a person started by writing to you.
So when a `lead <cid> <SYM> <rule>` line wakes you in a routine run:
1. Do not run `pipeline open` and do not carry the lead over to a later routine run.
2. Write Arun a short alert with message_user: the price, the dated news, what you did not check. Label it "quick look, not a desk review" and offer the full review.
3. `/home/rakazo/agent004/bin/pipeline close <cid> --note '<what you sent>'`.
Never record the evidence, narrative or analyst stages yourself under PIPELINE_ROLE: the separation is the point of the pipeline.

## The full review, in a run Arun started
1. `/home/rakazo/agent004/bin/pipeline open <cid>`. It gathers the fact pack and writes four briefs to
   `state/desk/tasks-<cid>.json`: evidence, narrative, analyst and "report" (yours).
2. In the SAME run, start two subagents with run_subagent, evidence and narrative, each with its brief from that file word for word.
   When both have recorded (`pipeline show <cid>`), start the analyst subagent with its brief. Do not do a stage's work yourself,
   and do not edit a stage's record. A subagent records with `PIPELINE_ROLE=<stage>` in front of the command, as its brief says.
3. Then do the report brief yourself (next section).
4. `open` refuses a lead at VERIFY (no source) and stops at the daily cap. A refusal is an answer: tell Arun only if it matters.

## When Arun asks you to look at a stock ("run the desk on XYZ")
`/home/rakazo/agent004/bin/pipeline lead XYZ --event '<what he asked, in his words>' --rule 'Arun asked' --source 'rakazo chat <date and time>'`, then `pipeline open <cid>`.
Tell him it is running and roughly when to expect it (three model stages, about 10 to 20 minutes).

## The report brief (yours)
1. `/home/rakazo/agent004/bin/pipeline risk <cid>`: the hard checks. You cannot argue with a failed check, change a limit or resize to squeeze under one.
2. `/home/rakazo/agent004/bin/pipeline show <cid>` and write to Arun with the message_user tool, at most 12 lines:
   the view; the 2 strongest observations with their sources; the strongest objection; what is missing; the invalidation;
   the risk result (PASS, or FAIL with each failed check by name); the intended paper order if it passed. Mark it "for your decision".
   Nothing is executed: there is no trading tool. Say "paper" for any order.
3. Add the analyst's prediction to predictions.md and `/home/rakazo/agent004/bin/remind add` for its check date.
4. `/home/rakazo/agent004/bin/pipeline close <cid> --note '<what you sent >'`, then you are done with this candidate.

## Keeping it healthy (work runs)
- `/home/rakazo/agent004/bin/pipeline list`: a candidate that has been OPEN for over an hour is stuck (a run ended before its stages finished).
  `pipeline show <cid>` says which stages are recorded; run the missing ones as subagents from `state/desk/tasks-<cid>.json`, once.
  If a stage fails again, tell Arun with message_user what broke and close the candidate with that note.
- The sub-agents can only record their own stage; a "refused" or "rejected" entry in the journal is the tool working, not a fault.
- Limits live in /home/rakazo/agent004/desk/risk.json. If you think one is wrong, say so to Arun once with the evidence. Only he changes it.
