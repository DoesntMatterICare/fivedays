import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkReply, compensation, dueAfterRecovery, makePlan, type Facts } from '../src/engine/rules.ts'

const asha: Facts = { today: '2027-01-02', fraudDate: '2027-01-02', lost: 20_000, cause: 'customer_negligence', bankReportedOn: '2027-01-02', portalReportedOn: '2027-01-02' }
const plan = (f: Partial<Facts> = {}) => makePlan({ ...asha, ...f })
const route = (f: Partial<Facts>, id: string) => plan(f).routes.find((r) => r.id === id)!

test('1. negligence, 20,000, nothing held: up to 17,000', () => assert.equal(plan().total, 17_000))
test('2. negligence, 20,000, 8,000 held: up to 18,200', () => {
  assert.equal(route({ held: 8_000 }, 'held').amount, 8_000)
  assert.equal(route({ held: 8_000 }, 'compensation').amount, 10_200)
  assert.equal(plan({ held: 8_000 }).total, 18_200)
})
test('3. RBI Illustration 1: 40,000 lost, 15,000 recovered: 21,250', () => {
  assert.equal(compensation(40_000, 15_000), 21_250)
  assert.equal(plan({ lost: 40_000, recovered: 15_000 }).total, 21_250)
})
test('4. exactly 50,000: up to 25,000', () => assert.equal(plan({ lost: 50_000 }).total, 25_000))
test('5. 50,001: no compensation', () => assert.equal(route({ lost: 50_001 }, 'compensation').status, 'closed'))
test('6. told the bank only: must still report to 1930', () => assert.equal(route({ portalReportedOn: null }, 'compensation').status, 'action'))
test('7. reported on day 5: borderline', () => assert.equal(route({ today: '2027-01-07', bankReportedOn: '2027-01-07', portalReportedOn: '2027-01-07' }, 'compensation').status, 'borderline'))
test('8. reported on day 6: too late', () => {
  const late = { today: '2027-01-08', bankReportedOn: '2027-01-08', portalReportedOn: '2027-01-08' }
  assert.equal(route(late, 'compensation').status, 'closed')
  assert.equal(plan(late).total, 0)
})
test('9. compensated before: no compensation', () => assert.equal(route({ compensatedBefore: true }, 'compensation').amount, 0))
test('10. third-party breach (Ravi): full 20,000', () => {
  assert.equal(plan({ cause: 'third_party' }).total, 20_000)
  assert.equal(plan({ cause: 'third_party', held: 5_000 }).total, 20_000)
})
test('11. held 49,999: FIR may not be needed', () => assert.equal(plan({ lost: 90_000, held: 49_999 }).firNeeded, 'maybe_not'))
test('12. held 50,000 or more: FIR needed', () => {
  assert.equal(plan({ lost: 90_000, held: 50_000 }).firNeeded, 'yes')
  assert.equal(plan({ lost: 90_000, held: 50_001 }).firNeeded, 'yes')
})
test('13. fraud on 26 December 2026 (Meena): held money only', () => {
  const p = plan({ today: '2026-12-26', fraudDate: '2026-12-26', lost: 6_500, held: 4_000, cause: 'willing_payment', bankReportedOn: null, portalReportedOn: '2026-12-26' })
  assert.equal(p.total, 4_000)
  assert.deepEqual(p.routes.filter((r) => r.amount > 0).map((r) => r.id), ['held'])
})
test('14. 17,000 paid, then 8,000 recovered: 1,200 more', () => assert.equal(dueAfterRecovery(20_000, 8_000, 17_000), 1_200))
test('15. RBI Illustration 2: 25,000 paid, all 40,000 recovered: 15,000 more', () => assert.equal(dueAfterRecovery(40_000, 40_000, 25_000), 15_000))
test('16. RBI Illustration 3: 25,000 paid, 15,000 recovered: 11,250 more', () => assert.equal(dueAfterRecovery(40_000, 15_000, 25_000), 11_250))

test('dates: report by, bank decision and Ombudsman', () => {
  const p = plan({ replyOn: '2027-01-20', today: '2027-01-20' })
  assert.deepEqual([p.reportBy, p.borderlineDay, p.bankDecisionBy, p.ombudsmanBy], ['2027-01-06', '2027-01-07', '2027-02-16', '2027-04-20'])
})
test('silent bank: late only after day 45', () => {
  assert.equal(plan({ today: '2027-02-16' }).bankIsLate, false)
  assert.equal(plan({ today: '2027-02-17' }).bankIsLate, true)
})
test('reply check: Asha gets two ticks and one flag', () =>
  assert.deepEqual(checkReply({ ...asha, replyOn: '2027-01-20' }, { reason: true, compensation: false }).map((c) => c.ok), [true, true, false]))
test('reply check: never runs on cases before 2027', () =>
  assert.deepEqual(checkReply({ ...asha, fraudDate: '2026-12-26', replyOn: '2027-01-20' }, { reason: true, compensation: false }), []))
test('the sum shown to the user matches the amount', () => {
  const sum = (o: Partial<Facts>) => plan(o).routes.find((r) => r.id === 'compensation')!
  assert.equal(sum({ held: 8_000 }).sum, '₹20,000 lost − ₹8,000 on hold = ₹12,000. 85% of ₹12,000 = ₹10,200.')
  assert.equal(sum({ held: 0 }).sum, '85% of ₹20,000 = ₹17,000.')
  assert.equal(sum({ lost: 50_000, held: 0 }).sum, '85% of ₹50,000 = ₹42,500. The limit is ₹25,000.')
  assert.equal(sum({ lost: 40_000, held: 0, recovered: 15_000 }).sum, '₹40,000 lost − ₹15,000 returned = ₹25,000. 85% of ₹25,000 = ₹21,250.')
  const all = sum({ held: 20_000 }); assert.equal(all.amount, 0); assert.equal(all.status, 'closed'); assert.equal(all.sum, undefined)
})
