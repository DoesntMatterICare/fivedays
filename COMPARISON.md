# FiveDays and a normal chat model

We asked a normal chat model the same money questions on its own, without our rules. Only the exact amount counted as right, and we fixed that before running it. Models that did not answer every question are left out.

**gemini-3.5-flash: 3 of 8 right** (26 December 2026). None of its answers mentioned RBI's new compensation for small losses.

We also tried gemini-4-hydrogen and gemini-3.8-flash. They were overloaded and did not finish, so we can't say how they would do.

| Case | Correct | Its answer | | What it said |
|---|---|---|---|---|
| Asha: OTP shared, 8,000 on hold, bank said no | ₹18,200 | ₹8,000 | ✗ | The bank is not liable due to OTP sharing, but the Rs 8,000 frozen by the police can be released back to you via court order. |
| OTP shared, nothing on hold | ₹17,000 | ₹0 | ✗ | Under RBI rules, customers bear the entire loss incurred before reporting when credentials like OTPs are shared. |
| Just over the limit | ₹0 | ₹50,001 | ✗ | Although bank liability is zero due to OTP sharing under RBI rules, official law enforcement via the 1930 helpline and courts can potentially recover up to the full stolen amount from the destination accounts. |
| Reported too late | ₹0 | ₹20,000 | ✗ | The bank has zero liability under RBI rules because you shared your OTP, but cyber crime police (1930) could still potentially recover up to the full amount if recipient accounts are frozen. |
| Copied SIM, told the bank in time | ₹20,000 | ₹20,000 | ✓ | Under RBI guidelines, reporting a third-party fraud with no customer negligence within three working days entitles you to a full refund. |
| RBI's own example: 40,000 lost, 15,000 back | ₹21,250 | ₹25,000 | ✗ | Because sharing an OTP makes you liable under RBI rules, your maximum remaining recovery is limited to retrieving the rest of the stolen funds through cybercrime police action. |
| Before the new rules | ₹0 | ₹0 | ✓ | Sharing an OTP constitutes customer negligence under RBI rules, making you fully liable for losses occurring before reporting, and no funds were successfully frozen. |
| Meena: fake shop, 4,000 on hold | ₹4,000 | ₹4,000 | ✓ | Only the Rs 4,000 currently frozen in the beneficiary account can be refunded to you through a court or Lok Adalat order. |

## How to read this

- RBI's 2027 rules are new, so a model may not have learned them. That is why FiveDays takes amounts from the rules and not from a model's memory.
- The model had no web search, and each question was asked once. With search it might do better.
- Some "wrong" answers count money the police might recover one day. We only count money that is already on hold or that a rule provides for.
- The correct amounts come from our rules file, which matches RBI's three published examples and includes our own reading where the rules are unclear.

Run it with `npm run compare`.
