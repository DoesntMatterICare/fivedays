// Made-up people and messages.
export type From = 'sms' | 'you' | 'hold' | 'bank'
export type SampleMessage = { today: string; from: From; text: string; caption: string; answers?: 'cause' }
export type Sample = { id: 'asha' | 'meena'; name: string; line: string; start: string; simulated: boolean; messages: SampleMessage[]; replies: Record<string, string> }

export const ASHA: Sample = {
  id: 'asha', name: 'Asha', line: 'She shared an OTP and lost ₹20,000. The bank said no.', start: '2027-01-02', simulated: true,
  replies: { cause: 'customer_negligence', confirm_cause: 'yes', reported: 'both' },
  messages: [
    { today: '2027-01-02', from: 'sms', caption: '₹20,000 leaves her account', text: 'DemoBank: Rs 20,000.00 debited from A/c XX4821 on 02-Jan-27 11:42 via IMPS to KYC UPDATE SERVICES. Ref 700212345678. Not you? Call the number on your card.' },
    { today: '2027-01-02', from: 'you', answers: 'cause', caption: 'She says what happened', text: 'A man called and said my KYC had expired and my account would be blocked today. I read him the OTP. Then the money was gone.' },
    { today: '2027-01-04', from: 'hold', caption: 'Some of the money is stopped', text: 'NCRP: Rs 8,000.00 linked to your complaint 30000000000001 has been put on hold. Visit the Money Restoration Module to apply.' },
    { today: '2027-01-20', from: 'bank', caption: 'The bank says no', text: 'Dear Customer, your complaint regarding Rs 20,000.00 has been examined. As the OTP was shared by you, the transaction is treated as customer negligence and your claim is rejected. The complaint is closed. Regards, DemoBank.' },
  ],
}
export const MEENA: Sample = {
  id: 'meena', name: 'Meena', line: 'She paid a fake online shop ₹6,500.', start: '2026-12-26', simulated: false,
  replies: { cause: 'willing_payment', confirm_cause: 'yes', reported: 'portal' },
  messages: [
    { today: '2026-12-26', from: 'sms', caption: '₹6,500 leaves her account', text: 'DemoBank: Rs 6,500.00 debited from A/c XX1954 on 26-Dec-26 10:05 via UPI to BEST MOBILE DEALS. Ref 636098765432.' },
    { today: '2026-12-26', from: 'you', answers: 'cause', caption: 'She says what happened', text: 'I ordered a phone from an Instagram shop. They blocked me after I paid. I reported it to 1930.' },
    { today: '2026-12-26', from: 'hold', caption: 'Some of the money is stopped', text: 'NCRP: Rs 4,000.00 linked to your complaint 30000000000002 has been put on hold. Visit the Money Restoration Module to apply.' },
  ],
}
export const BANK_REPLIES = [
  { label: 'Say no, with a reason', text: ASHA.messages[3].text },
  { label: 'Say no, with no reason', text: 'Your claim of Rs 20,000.00 has been rejected. The complaint is closed.' },
  { label: 'Pay it all back', text: 'Rs 20,000.00 has been credited back to your account.' },
]
export const FROM_NAME: Record<From, string> = { sms: 'Bank SMS', you: 'In her words', hold: 'Hold message', bank: "The bank's reply" }
