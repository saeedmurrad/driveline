import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';

test('CAR-06 Finance calculator', { tag: tagsFor('CAR-06') }, async ({ page, site }) => {
  const calc = page.locator('app-finance-calculator');
  const slider = calc.locator('#fc-deposit');
  // innerText, so the figures read as shown; some labels are styled in capitals, so the checks ignore case.
  const figures = async () => (await calc.innerText()).replace(/\s+/g, ' ');
  const monthly = async () => Number((/£([\d,]+)\s*\/\s*mo/i.exec(await figures()) ?? [])[1]?.replace(/,/g, '') ?? NaN);

  await test.step('1. Open the Finance tab on car 10475', async () => {
    await site.go('/vehicle/10475');
    await page.getByRole('button', { name: 'Finance', exact: true }).click();
    await expect(calc, 'The finance calculator shows').toBeVisible();
    const t = await figures();
    test.info().annotations.push({ type: 'measured', description: `Opening figures: ${t.slice(0, 400)}` });
    expect(t, '£0 deposit').toMatch(/Deposit £0\b/i);
    expect(t, '60 months').toMatch(/60 payments/i);
    expect(t, '£232/mo').toMatch(/£232\/mo/i);
    expect(t, 'Amount of credit £10,950').toMatch(/Amount of credit £10,950/i);
    expect(t, 'Interest £2,977').toMatch(/Interest £2,977/i);
    expect(t, 'Total amount payable £13,927').toMatch(/Total amount payable £13,927/i);
    expect(t, '9.9% APR representative').toMatch(/9\.9% APR representative/i);
  });

  await test.step('2. Move the deposit slider and pick 24, 36, 48 and 60 months', async () => {
    const at0 = await monthly();
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(slider, 'One step of the slider is £250').toHaveValue('250');
    await expect(calc, 'The deposit shows £250').toContainText(/Deposit\s*£250\b/i, { useInnerText: true });
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    expect(await slider.inputValue(), 'Four steps make £1,000').toBe('1000');
    expect(await monthly(), 'The monthly payment drops at once when the deposit goes up').toBeLessThan(at0);
    const seen: string[] = [];
    let previous = Infinity;
    for (const term of [24, 36, 48, 60]) {
      await calc.getByRole('radio', { name: new RegExp(`\\b${term}\\b`) }).click();
      await expect(calc.getByRole('radio', { name: new RegExp(`\\b${term}\\b`) }), `${term} months is chosen`).toHaveAttribute('aria-checked', 'true');
      await expect(calc, `${term} payments`).toContainText(new RegExp(`\\b${term} payments`, 'i'), { useInnerText: true });
      const m = await monthly();
      seen.push(`${term} months £${m}/mo`);
      expect(m, `A longer term (${term} months) gives a lower monthly payment`).toBeLessThan(previous);
      previous = m;
    }
    test.info().annotations.push({ type: 'measured', description: `£1,000 deposit: ${seen.join(', ')}` });
  });

  await test.step('3. Drag the deposit to its maximum', async () => {
    expect(await slider.getAttribute('step'), 'The deposit moves in £250 steps').toBe('250');
    expect(await slider.getAttribute('max'), 'The maximum is half the price (£5,250)').toBe('5250');
    await slider.focus();
    await page.keyboard.press('End');
    expect(await slider.inputValue(), 'The slider is at its maximum').toBe('5250');
    const t = await figures();
    expect(t, 'Deposit £5,250').toMatch(/Deposit £5,250/i);
    expect(t, 'Credit is the price minus the deposit (£5,700)').toMatch(/Amount of credit £5,700/i);
    await expect(
      page.getByText(/Illustrative Hire Purchase example at 9\.9% APR representative.*subject to status/),
      'The ‘Illustrative Hire Purchase … subject to status’ note is shown',
    ).toBeVisible();
  });
});
