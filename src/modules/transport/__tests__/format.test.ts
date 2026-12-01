/**
 * How the boat log is written: litres without trailing zeros, money as the website shows it, and the reading of the fuel gauge
 * (the current fuel of the tank plus its reserve, coral under the reserve).
 */
import { dollars, fuelGaugeLabel, fuelReading, hours, litres, numberText, peopleText, price } from '../format';

describe('numbers as the log shows them', () => {
  it('drops trailing zeros and keeps thousands separators', () => {
    expect(numberText(25)).toBe('25');
    expect(numberText(12.5)).toBe('12.5');
    expect(numberText(12.25)).toBe('12.25');
    expect(numberText(1234.5)).toBe('1,234.5');
    expect(numberText(0)).toBe('0');
    expect(numberText(12.345)).toBe('12.35');
    expect(numberText(12.344)).toBe('12.34');
    expect(numberText(-3)).toBe('-3');
    expect(numberText(Number.NaN)).toBe('');
  });

  it('writes litres, hours and a price', () => {
    expect(litres(380)).toBe('380 L');
    expect(litres(0.67)).toBe('0.67 L');
    expect(litres(Number.NaN)).toBe('');
    expect(hours(0.75)).toBe('0.75 h');
    expect(hours(2)).toBe('2 h');
    expect(price(1.5)).toBe('$1.50');
    expect(price(0)).toBe('–');
  });

  it("shows money with the dollar sign the website's transport page uses", () => {
    expect(dollars(45)).toBe('$45.00');
    expect(dollars(1284.35)).toBe('$1,284.35');
    expect(dollars(0)).toBe('$0.00');
  });

  it('counts guests and staff in words, leaving out what is zero', () => {
    expect(peopleText(8, 1)).toBe('8 guests · 1 staff');
    expect(peopleText(1, 0)).toBe('1 guest');
    expect(peopleText(0, 3)).toBe('3 staff');
    expect(peopleText(0, 0)).toBe('');
  });
});

describe('the reading of the fuel gauge', () => {
  it('is the current fuel of the tank plus the reserve, with the reserve line where it belongs', () => {
    const reading = fuelReading(642, 500, 200);
    expect(reading).toEqual({ capacity: 700, ratio: 642 / 700, percent: 92, reserveAt: 200 / 700, underReserve: null });
    expect(fuelReading(150, 500, 200).underReserve).toBe(200);
    // Exactly on the reserve is not below it.
    expect(fuelReading(200, 500, 200).underReserve).toBeNull();
  });

  it('never fills more than the tank, and reads 0 for a negative balance or a tank that is not set', () => {
    expect(fuelReading(900, 500, 200).ratio).toBe(1);
    expect(fuelReading(900, 500, 200).percent).toBe(100);
    expect(fuelReading(-20, 500, 200).ratio).toBe(0);
    expect(fuelReading(300, 0, 0)).toEqual({ capacity: 0, ratio: 0, percent: 0, reserveAt: null, underReserve: null });
  });

  it('draws no reserve line when there is no reserve', () => {
    expect(fuelReading(300, 500, 0)).toEqual({ capacity: 500, ratio: 0.6, percent: 60, reserveAt: null, underReserve: null });
  });

  it('says the value in the label for a screen reader, and the words when the fuel is under the reserve', () => {
    expect(fuelGaugeLabel(fuelReading(642, 500, 200), 642)).toBe('642 litres of 700 in the tank, 92 percent. Above the reserve line.');
    expect(fuelGaugeLabel(fuelReading(150, 500, 200), 150)).toBe('150 litres of 700 in the tank, 21 percent. Below the reserve of 200 litres.');
    expect(fuelGaugeLabel(fuelReading(300, 500, 0), 300)).toBe('300 litres of 500 in the tank, 60 percent.');
    expect(fuelGaugeLabel(fuelReading(300, 0, 0), 300)).toBe('The tank size is not set.');
  });
});
