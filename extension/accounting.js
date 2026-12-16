import { hourlyRateFor, readPay } from "./pay.js";
import { isDay } from "./tracking.js";

function decimalCurrency(currency) {
  const options = new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions();
  const digits = options.maximumFractionDigits;
  return new Intl.NumberFormat("en-US", {
    useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
}

export const currencyDigits = currency => decimalCurrency(currency).resolvedOptions().maximumFractionDigits;

export function paymentRecord(day, amount, currency, today) {
  if (!isDay(day) || day < "0001-01-01" || day > today) throw new Error("Choose a payment date through today.");
  if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000_000) {
    throw new Error("Enter a valid nonnegative gross payment.");
  }
  return { day, amount: Number(decimalCurrency(currency).format(amount)) };
}

export function paymentDifference(expected, received, currency) {
  const format = decimalCurrency(currency);
  // Compare the amounts shown on screen, using the currency's precision.
  const minor = value => BigInt(format.format(value).replace(".", ""));
  return Number(minor(received) - minor(expected)) / 10 ** format.resolvedOptions().maximumFractionDigits;
}

export function timesheetCsv(days, settings) {
  const pay = readPay(settings);
  const hours = ms => (ms / 3_600_000).toFixed(4);
  const gross = decimalCurrency(pay.currency).format;
  const rows = ["date,regular_hours,overtime_hours,paid_hours,hourly_rate,estimated_gross,currency"];
  for (const { day, ms, otMs, rate, amount } of days) {
    rows.push([day, hours(ms - otMs), hours(otMs), hours(ms), rate ?? hourlyRateFor(pay, day),
      gross(amount), pay.currency].join(","));
  }
  return rows.join("\r\n") + "\r\n";
}
