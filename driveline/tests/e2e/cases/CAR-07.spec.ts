import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';

// Car 10475 is a 2019 Audi A6 Avant (src/app/data/vehicles.data.ts).
test('CAR-07 Apply for this quote', { tag: tagsFor('CAR-07') }, async ({ page, site }) => {
  await test.step('In the finance tab set a deposit and term, then click Apply for this quote', async () => {
    await site.go('/vehicle/10475');
    await page.getByRole('button', { name: 'Finance', exact: true }).click();
    const calc = page.locator('app-finance-calculator');
    await calc.locator('#fc-deposit').focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight'); // £1,000
    await calc.getByRole('radio', { name: /\b36\b/ }).click();
    await expect(calc, 'Deposit £1,000 over 36 months is set').toContainText('36 payments');
    await calc.getByRole('link', { name: 'Apply for this quote' }).click();
    await expect(page, 'The finance page opens').toHaveURL(/\/finance/);
  });

  await test.step('The finance page has this car, the deposit and the term filled in', async () => {
    const field = page.locator('[name="vehicleOfInterest"]');
    const deposit = page.getByLabel('Deposit (£)');
    const term = page.getByRole('combobox', { name: 'Preferred loan term' });
    await expect(field, 'The Vehicle of Interest box is on the page').toBeVisible();
    const read = (box: typeof field) => box.inputValue({ timeout: 2_000 }).catch(() => '(no box)');
    const value = await field.inputValue();
    test.info().annotations.push({
      type: 'measured',
      description: `Vehicle of Interest: “${value}” · deposit: “${await read(deposit)}” · term: “${await read(term)}” · address: ${page.url()}`,
    });
    expect.soft(value, 'Vehicle of Interest is filled in with this car (Audi A6 Avant)').toMatch(/Audi.*A6/i);
    await expect.soft(deposit, 'Deposit is the £1,000 chosen in the calculator').toHaveValue('1000');
    await expect.soft(term, 'Loan term is the 36 months chosen in the calculator').toHaveValue('36');
  });
});
