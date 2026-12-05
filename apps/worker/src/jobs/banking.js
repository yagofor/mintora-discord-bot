import { matureDeposits, payBankInterest } from '@mintora/core/economy/deposits.js';
import { accrueLoanInterest, processOverdueLoans } from '@mintora/core/economy/loans.js';
import { job } from '../scheduler.js';

job('bank-interest', '10 0 * * *', async () => {
  const result = await payBankInterest();
  return { paid: result.paid, total: result.total.toString() };
});

job('deposits-mature', '*/10 * * * *', async () => ({ matured: await matureDeposits() }));

job('loan-interest', '20 0 * * *', async () => ({ accrued: await accrueLoanInterest() }));

job('loan-overdue', '15 * * * *', async () => processOverdueLoans());
