# 30-day pilot offer: HVAC lead response (DRAFT for Shane)

Status: draft, 2026-12-24. Not sent to anyone. Prices and vendor are open on purpose. **The pilot cannot start on what exists today; see "Not built yet".**

## The offer in one paragraph

For 30 days, every web form, email and missed-call reply your company gets is read, sorted and answered with a draft in your wording, with visit windows from your calendar. Your office approves each reply and confirms each visit. Emergencies skip the queue and go to your on-call person. At the end we compare booked jobs with your own baseline, and you decide whether to keep it. The pilot is free.

## What the pilot includes

- Setup for one company and one location: service area, hours, job types, who gets what.
- A reply template for each need: no cooling, no heat, maintenance, new system quote, commercial, other, out of area, emergency. The owner approves the wording before anything goes live.
- A drafted reply and a follow-up task for each lead. A person approves every reply; nothing goes out on its own.
- A log of every message and what was done with it.
- A weekly check-in: what came in, what was missed, what wording to change.
- An end-of-pilot comparison with the baseline.

Not included: answering calls live, quoting prices, dispatching, or replacing the office.

## What the owner must provide

- One person who approves replies during office hours, and an on-call person for after hours.
- Access to where leads arrive (web form, inbox, phone provider) and to the calendar or a daily list of open windows.
- Service area, hours, job types, and how much notice a visit needs.
- Sign-off on all wording. The safety lines need a look from their insurer or licence holder.
- Baseline records (below), **before** day 1.
- Agreement on how customer data is stored, and deleted if they stop.

## How booked jobs are measured

Agree this in writing before day 1.

1. **Definition.** A booked job is a visit on the calendar with a customer name and a date, that came from a new inquiry. Repeat visits and jobs the owner found another way do not count.
2. **Baseline.** The owner's own records, for the 30 days before the pilot and, if they have it, the same 30 days a year earlier. HVAC demand follows the weather, so the month before alone can mislead.
3. **Count for both periods:** inquiries by channel, how many got a reply, time to first reply, booked jobs, and booked jobs divided by inquiries.
4. **Main measure:** booked jobs divided by inquiries. The raw count moves with the weather.
5. **Second measure:** inquiries that got no reply at all.
6. **If the baseline is missing,** say so. Report the pilot's own numbers and make no before-and-after claim.

One company for 30 days is a small sample. It can show whether missed inquiries stopped being missed. It cannot prove a percentage lift, and the write-up should say that.

## Not built yet

| Gap | State today |
|---|---|
| Live phone and text channel, including missed-call text-back | Nothing. The demo uses plain text in a file |
| HVAC in the n8n workflows | Not wired. The rules, checks and templates exist as tested code only (steps in `NEXT.md`) |
| A model run on HVAC messages | Never done. The prompts are written and untested |
| Real calendar | Fixture file. Windows are not held or booked |
| The owner's CRM or field-service software | None. The original build writes to HubSpot |
| Alert to the on-call phone | None. An emergency makes a HubSpot task |
| Safety text sent without waiting for approval | None. Every reply waits for a person |
| Hosting | None. The original runs on a laptop; a pilot needs something always on |
| Real contacts | Demo mode is on and refuses real addresses |

## Running cost

The only measured figure in this repo is $0.0013 per message including the draft (`docs/COST_REVIEW.md`), for the original consultancy build. HVAC has not been measured; its prompt asks for more fields. Phone, text, hosting and CRM costs are unknown until a vendor is chosen.

## Open decisions

1. **Channel vendor** for calls and texts. Ask each about business-texting registration, customer consent and opt-out, and how long approval takes; that could decide the start date.
2. **Price:** setup fee and monthly retainer. Open. Also: does the owner cover phone and text costs during the free pilot?
3. **Who owns the accounts** (phone number, text registration, calendar, CRM, model key). Recommendation: the owner holds the number and the customer data, so leaving is clean. Shane holds the workflow and the model key, and bills through the retainer.
4. **Emergency text without approval.** Recommendation: the fixed safety text is the one message worth sending automatically, once the owner and their insurer approve it. This changes the "a person approves everything" rule, so it is Shane's call.
5. **After-hours approval.** If nobody approves until morning, a night lead still waits. Either the on-call person approves by phone, or the owner accepts a fixed after-hours acknowledgement that sends itself.
6. **What ends the pilot early:** a missed emergency, a wrong promise sent, or the owner stopping approvals.
7. **Terms.** Data handling, liability around safety messages, and what happens on day 31. Have a lawyer look before the first signature.
