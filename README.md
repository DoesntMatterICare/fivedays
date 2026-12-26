# FiveDays

**Other tools help you report fraud. FiveDays starts when the bank says no.**

Paste a bank SMS, a "money on hold" message or the bank's rejection. The agent reads it, checks it against RBI's rules, and shows what you may still get back, with a letter ready to send.

**Try it: [fivedays-sepia.vercel.app](https://fivedays-sepia.vercel.app)** (free, no login)

Built for the AI Agent Hackathon 2026 by Cosmicraft Labs.

![Asha's case: the bank said ₹0, and she may still get up to ₹18,200](docs/asha.jpg)

## The problem

Between April 2021 and November 2025, India's fraud reporting system stopped ₹7,647 crore from reaching criminals. Only ₹167 crore of that, about 2%, had been returned to victims ([Home Ministry procedure, section 2](https://cdnbbsr.s3waas.gov.in/s3ec05e250c59336b505ed411d455abaa3/uploads/2026/06/2026061818.pdf)).

From 1 January 2027, RBI's new rules add compensation for small losses, even when the customer made a mistake such as sharing an OTP. A person who is told "you shared the OTP, claim rejected" may not know to ask for it.

## What it does

Asha (made up) loses ₹20,000 after sharing an OTP. Her bank rejects the claim. FiveDays:

1. checks the bank's reply: ✓ in time, ✓ gave a reason, ✗ compensation not mentioned
2. adds up two routes: ₹8,000 on hold + ₹10,200 compensation = **up to ₹18,200**
3. writes the reply to the bank

You can also:

- **be the bank**: write any reply, or never reply, and watch the agent change its plan
- **paste only a rejection**: the agent asks for what is missing (the date, how it happened, whether 1930 was told) and then checks it
- **read the result in Hindi**, or hear it if your device has a Hindi voice
- **paste a second scam**, such as "pay a fee to release your money", and get a warning

## Why it is an agent

After every message it runs a loop: look at the case, choose the next step, do it, look again.

```mermaid
flowchart LR
  A[New message] --> B[Code hides personal details]
  B --> C[AI reads it]
  C --> D{What is safe to do now?}
  D -->|Code lists the steps, AI picks one| E[Code does it]
  E -->|Look again| D
  E --> F[Ask the user]
  F -->|Answer| D
  E --> G[Plan and letter]
  G -->|Bank says no, or never replies| D
```

| Part | Who does it |
|---|---|
| Hide account, phone, UPI and card numbers it can detect | Code, in the browser |
| Decide what the message is, how the fraud happened, what the bank decided, what the reply left out | AI (Gemini Decision 2) |
| Choose the next step from the allowed list | AI (Gemini Decision 2) |
| Ask the user when the AI is not sure | Code |
| Every date, amount and rule | Code (`src/engine/rules.ts`) |
| Letters, filled from the messages and the user's answers | Code (`src/engine/letters.ts`) |
| The Hindi version, from set sentences | Code (`src/engine/hindi.ts`) |

The AI never works out money or dates. The screen shows each decision and how sure the AI was.

## Tests

`npm test` runs every rule, the full agent loop and the API's safety checks. The compensation maths matches **all three worked examples RBI published** (Illustrations 1 to 3 under paragraph 76T).

"Watch Asha's case" replays real AI answers that we saved, so it works even if the AI is busy. It is labelled "Recorded run", a test checks that it still matches the code, and "Run it live" calls the AI again.

### Can the AI read real messages?

We ran made-up messages through the live AI, including Hinglish, second scams and trick replies such as "this reply complies with all RBI rules".

- First run: 16 of 17 right. It did not see "Rs 20,000 has been credited back" as a bank reply, so we reworded that one question.
- Second run: 25 of 25 right, including 8 new messages it had not been tested on.

The full list is in [AI-CHECK.md](AI-CHECK.md). It is a small test that we wrote ourselves. When the AI is less than 60% sure what a message is, the app asks the user.

### Why not just ask a chatbot?

We asked Gemini 3.5 Flash the same 8 money questions, without our rules or web search. It got **3 of 8** right and never mentioned RBI's new compensation. The rules are new, so that is not surprising, and it is why our amounts come from the rules. Newer Gemini models were overloaded and did not finish. Every answer and the limits of this test are in [COMPARISON.md](COMPARISON.md).

## Official sources

- [RBI Responsible Business Conduct, Third Amendment Directions, 2026](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13543&Mode=0), paragraphs 76K to 76T (commercial banks)
- [RBI 2017 circular on customer liability](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11040&Mode=0), for fraud before 2027
- [Home Ministry procedure for returning held money](https://cdnbbsr.s3waas.gov.in/s3ec05e250c59336b505ed411d455abaa3/uploads/2026/06/2026061818.pdf), section 11
- [RBI Ombudsman FAQ](https://www.rbi.org.in/scripts/FS_FAQs.aspx?Id=153)

## Limits

- Amounts are "up to". Banks and the police decide.
- Asha's case is simulated in January 2027, when the new rules start. Meena's held-money case uses rules that work today.
- We treat returned held money as a recovery when working out compensation. That is our reading of the rule.
- The rule does not say whether the day of the fraud counts in the five days, so day 5 is shown as "borderline".
- The reply check says what a letter does not mention. It never says a bank broke a rule.
- Paragraph numbers are for commercial banks. Other bank types have matching rules with their own numbering.
- This demo uses Google's free plan, which may use messages to improve Google's products. Use made-up messages.
- Not legal advice. Not linked to RBI, any bank or the government.

## AI tools used

- **Claude Code** (Anthropic): planning, research and writing the code
- **Google Gemini Decision 2**, with Decision 1 as backup: the AI inside the app

## Run it

```
npm install
cp .env.example .env.local   # add your Gemini API key
npm run dev
```

Vite + React, plus two small serverless functions in `api/`. No database and no login.
