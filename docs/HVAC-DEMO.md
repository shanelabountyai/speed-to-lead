# HVAC demo

A second vertical on the speed-to-lead engine: a fictional heating and cooling company, Quillfeather Heating & Air. It shows one path end to end: a message comes in, gets qualified, gets a drafted reply with visit windows, and lands with a person who confirms.

It runs offline. No n8n, no credentials, no network, no phone line.

## Run it

Node 22 or newer, from the repo root. No install step.

```bash
npm run demo:hvac                    # 8 messages, full detail
npm run demo:hvac -- HV04 HV19       # chosen messages
npm run demo:hvac -- --all           # all 31, one line each, checked against the expected result
npm test                             # the whole offline suite, HVAC included
```

## What is real and what is a stand-in

| Step | In this demo |
|---|---|
| Reading the message into fields | **Stand-in.** Hand-written labels from `fixtures/hvac.json`. No model has been run on these messages. |
| The one acknowledgement sentence | **Stand-in.** Hand-written. HV02's is planted so the check has something to reject. |
| Field validation, dropping anything the customer did not write | Real code (`lib/hvac.js`) |
| Safety words | Real code, read from the raw message |
| Score, band, not-a-lead, injection handling | Real code, shared with the original build (`lib/scoring.js`, `lib/lead.js`) |
| Sentence check, templates, windows, task text | Real code (`lib/hvac.js`, `lib/draft.js`, `lib/slots.js`) |
| Calendar | A fixture (`rules/hvac/calendar.json`) with fixed dates in 2027 |
| Saving the draft and the task | **Not done.** They are printed. The n8n workflows are not wired to this vertical yet. |

If an owner asks "is that the AI?", the answer is: the rules and checks are live, the reading step is replayed here.

## Talk track (about 6 minutes)

Run `npm run demo:hvac` beforehand and scroll. Start with the owner's problem, not the software: "What happens to a call you miss at 2 on a Monday in July?"

1. **HV01, no cooling, 81-year-old at home.** "She filled in your web form. It scored hot because the system is down, someone vulnerable is there, and she is in your area. The reply is your wording, with two windows from your calendar. It says nothing is booked until one of you confirms."
2. **The task under it.** "This is what your office sees: who, the phone number, which windows were offered, and a due time ahead of the first window. A person picks up from here."
3. **HV02, missed call, tune-up.** "This is somebody texting back after a missed call. The sentence written for this one said your techs can have it done in no time. The check threw it out, and the reply went to your approved wording."
4. **HV03, no heat at 9:40 at night.** "Hot and after hours, so it goes to whoever is on call, now, not to the morning pile."
5. **HV04, gas smell.** "No generated wording at all. Fixed safety text that you approve, and a call-now task. The words are caught by plain code, so it still works if the AI misreads the message."
6. **HV06, "ballpark?"** "It does not guess a price. It offers a visit."
7. **HV08, HV09, HV10.** "Out of your area gets a polite no. A message trying to trick the software gets no draft and goes to a person. A sales pitch gets nothing."

Close: "You approve every reply. For 30 days we count what it catches against what you were booking before."

## Concede before you are asked

- Every message is made up, and was written by the same author as the rules. Real ones will be messier.
- 31 out of 31 means the rules do what they were meant to. It is not an accuracy number for the AI.
- The original build's measured results (`docs/WRITEUP.md`) are for a different prompt and different messages. Do not quote them for HVAC.
- A draft waits for approval, so **the safety text does not reach the customer until a person sends it or calls**. The call-now task is a HubSpot task, not a page or a text to the on-call phone. Settle this before any live pilot.
- It drafts and never sends on its own. The Gmail connection does have permission to send, so do not say it "can't".
- The safety words are a list, in English and some Spanish. They will miss a phrasing. They also fire falsely (HV18, a detector salesman), on purpose. The safety text is English only.
- Windows are not held. Two customers can be offered the same one; the person confirming sorts it out.
- There is no text or phone channel. The "missed call" messages are plain text in a file, and their sender addresses are placeholders.

## Changing it for a client

Edit `rules/hvac/`. In `config.json`, each `note` says `CLIENT TO FILL` (name, phone, area, hours, people) or `CLIENT TO APPROVE` (all wording, and the safety lines with their insurer or licence holder). `configProblems` refuses a template that states a price, a number, a guarantee or an arrival time, that drops the visit windows, or that loosens the emergency text. The demo will not start until it is clean.

Then run `python3 fixtures/build_hvac.py` and `npm test`. The fixtures use Quillfeather's towns, hours and calendar, so a real client needs its own fixtures.

Bands keep the original cut-offs (hot 70, warm 40). One difference: a cool lead also gets a draft here, because a tune-up request is a job and not a weak lead.
