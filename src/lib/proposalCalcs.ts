/** Exact decimal arithmetic on the decimal representation sent in JSON to SQL.
 * Keep fractions until monetary boundaries; ties round away from zero, like
 * PostgreSQL round(numeric, 2). Never round a unit price before multiplication.
 * Callers must pass operands separately: money(a * b) cannot undo float error.
 */
type Fraction = { n: bigint; d: bigint };
const decimal = (value: number): Fraction => {
  if (!Number.isFinite(value)) throw new Error("Valor monetário deve ser finito.");
  const [coefficient, exponent = "0"] = String(value).toLowerCase().split("e");
  const [integer, fraction = ""] = coefficient.split(".");
  const scale = fraction.length - Number(exponent);
  const n = BigInt(integer + fraction);
  return scale >= 0 ? { n, d: 10n ** BigInt(scale) } : { n: n * 10n ** BigInt(-scale), d: 1n };
};
const add = (a: Fraction, b: Fraction): Fraction => a.d === b.d
  ? { n: a.n + b.n, d: a.d }
  : { n: a.n * b.d + b.n * a.d, d: a.d * b.d };
const multiply = (a: Fraction, b: Fraction): Fraction => ({ n: a.n * b.n, d: a.d * b.d });
const divide = (a: Fraction, b: Fraction): Fraction => {
  if (b.n === 0n) throw new Error("Divisor monetário não pode ser zero.");
  const sign = b.n < 0n ? -1n : 1n;
  return { n: a.n * b.d * sign, d: a.d * b.n * sign };
};
const roundedCents = ({ n, d }: Fraction): bigint => {
  const magnitude = (n < 0n ? -n : n) * 100n;
  const cents = magnitude / d + (magnitude % d * 2n >= d ? 1n : 0n);
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Valor monetário excede a precisão suportada.");
  return n < 0n ? -cents : cents;
};
const roundedMoney = (value: Fraction) => Number(roundedCents(value)) / 100;
export const money = (value: number) => roundedMoney(decimal(value));
export const moneySum = (...values: number[]) => roundedMoney(values.map(decimal).reduce(add, decimal(0)));
export const moneyProduct = (...values: number[]) => roundedMoney(values.map(decimal).reduce(multiply, decimal(1)));
/** Sum unrounded products, then round once (e.g. commissions per lodging). */
export const moneySumProducts = (terms: number[][]) => roundedMoney(terms
  .map(values => values.map(decimal).reduce(multiply, decimal(1)))
  .reduce(add, decimal(0)));
export const lineTotal = (unit: number, quantity: number) => moneyProduct(unit, quantity);
export const supplierCommission = (cost: number, percent: number) => roundedMoney(divide(multiply(decimal(cost), decimal(percent)), decimal(100)));
export const proposalDiscount = (subtotal: number, percent: number, fixed: number) =>
  roundedMoney(add(divide(multiply(decimal(money(subtotal)), decimal(percent)), decimal(100)), decimal(fixed)));
export function splitGroupTotal(total: number, people: number, courtesies: number) {
  if (!Number.isInteger(people) || people <= 0 || !Number.isInteger(courtesies) || courtesies < 0 || courtesies >= people) {
    throw new Error("Informe um grupo válido com pelo menos um pagante.");
  }
  const paying = people - courtesies;
  const cents = Number(roundedCents(decimal(total)));
  const lowerCents = Math.floor(cents / paying);
  const upperCount = cents - lowerCents * paying;
  return { total: money(total), paying, perPerson: money(total) / paying,
    lowerAmount: lowerCents / 100, lowerCount: paying - upperCount,
    upperAmount: (lowerCents + 1) / 100, upperCount };
}
export function resizeFixedPrice(value: number, cost: number, oldQuantity: number, newQuantity: number) {
  if (newQuantity <= 0) return { value, cost };
  return { value: lineTotal(value, oldQuantity) / newQuantity, cost: lineTotal(cost, oldQuantity) / newQuantity };
}
export function operatingProfit(revenue: number, cost: number, commission: number, deductions: number) {
  return moneySum(revenue, -cost, commission, -deductions);
}

/** Undefined/null means absent; zero is an explicitly recorded cost. */
export function recordedCost(cost: number | null | undefined): number | undefined {
  return cost != null && Number.isFinite(cost) ? cost : undefined;
}

export const CALC_V1 = "atmos-2026-09-v1";
export const CALC_V2 = "atmos-2026-12-v2";
export type CalculationVersion = typeof CALC_V1 | typeof CALC_V2;

/** Price rule, mirrored by public.proposal_pricing_from_bundle (same version, same cents).
 * v1 (old, kept for approved/signed proposals): discount on itinerary items only, then
 * add service and ATMOS-paid lodging, then gross up tax.
 * v2 (§5.14 item 6): discount on the gross revenue (items + service + ATMOS lodging);
 * tax "por dentro" on the net revenue: total = net ÷ (1 − tax).
 * Round monetary stages, never the rateio. Not a claim about tax legislation. */
export function proposalPriceTotals(input: {
  subtotal: number; serviceRevenue: number; accommodationRevenue: number;
  discountPercent: number; discountFixed: number; taxPercent: number;
}, version: CalculationVersion = CALC_V1) {
  const { subtotal, serviceRevenue, accommodationRevenue, discountPercent, discountFixed, taxPercent } = input;
  if (Object.values(input).some(value => !Number.isFinite(value) || value < 0)) {
    throw new Error("Preços, descontos e imposto devem ser números válidos e não negativos.");
  }
  if (discountPercent > 100 || taxPercent >= 100) {
    throw new Error("Desconto percentual deve ser até 100%; imposto deve ser menor que 100%.");
  }
  if ([discountPercent, discountFixed, taxPercent].some(value => money(value) !== value)) {
    throw new Error("Informe descontos e imposto com no máximo duas casas decimais.");
  }
  const service = money(serviceRevenue);
  const lodging = money(accommodationRevenue);
  let discountValue: number, base: number, afterDiscount: number;
  const grossRevenue = moneySum(money(subtotal), service, lodging);
  if (version === CALC_V1) {
    discountValue = proposalDiscount(subtotal, discountPercent, discountFixed);
    if (discountValue > money(subtotal)) throw new Error("O desconto não pode exceder o subtotal dos itens do roteiro.");
    afterDiscount = moneySum(money(subtotal), -discountValue);
    base = moneySum(afterDiscount, service, lodging);
  } else {
    discountValue = proposalDiscount(grossRevenue, discountPercent, discountFixed);
    if (discountValue > grossRevenue) throw new Error("O desconto não pode exceder a receita bruta da proposta.");
    base = moneySum(grossRevenue, -discountValue);
    // Items' share after the whole discount (used for per-person lodging variants).
    afterDiscount = moneySum(base, -service, -lodging);
  }
  const total = roundedMoney(divide(multiply(decimal(base), decimal(100)), add(decimal(100), decimal(-taxPercent))));
  if (total > 99999999.99) throw new Error("O total excede o limite monetário da proposta.");
  return { grossRevenue, discountValue, afterDiscount, base, netRevenue: base, total, taxValue: moneySum(total, -base) };
}

/** Proposal DRE (v2), mirrored by finance_private.proposal_result:
 * net revenue − costs − payment fees + supplier commissions = profit before the seller's
 * commission; seller commission = that profit × % (zero when it is negative);
 * ATMOS profit % is on the net revenue. */
export function proposalResultV2(input: {
  netRevenue: number; costs: number; paymentFees: number; supplierCommissions: number; sellerCommissionPercent: number;
}) {
  const { netRevenue, costs, paymentFees, supplierCommissions, sellerCommissionPercent } = input;
  const profitBeforeSeller = moneySum(netRevenue, -costs, -paymentFees, supplierCommissions);
  const sellerCommission = profitBeforeSeller > 0 ? supplierCommission(profitBeforeSeller, sellerCommissionPercent) : 0;
  const profit = moneySum(profitBeforeSeller, -sellerCommission);
  const marginPercent = netRevenue > 0 ? (profit / netRevenue) * 100 : 0;
  return { profitBeforeSeller, sellerCommission, profit, marginPercent };
}

/** Forma e taxa por parcela (§5.14 7.1/7.2), mirrored by finance_private.proposal_payment_fees:
 * parcela = total × %; taxa = parcela × % da forma (1x = taxa base; Nx = taxa daquele nº) + taxa fixa.
 * Taxa em branco → "rate_missing" (conta 0). Quem paga: "client" → acréscimo na parcela, fora do total e da DRE;
 * "atmos" ou a definir (null) → "Taxas de pagamento" na DRE. */
export type FeePayer = "atmos" | "client" | null;
export type PaymentMethodRates = { id: string; fee_percent: number | string | null; fee_fixed: number | string | null; installment_fees: Record<string, number | string | null> | null };
export type InstallmentFeeInput = { percent: number; payment_method_id?: string | null; card_installments?: number | null; fee_payer?: FeePayer };
export type InstallmentFee = { amount: number; rate: number | null; fee: number | null; amountDue: number; status: "ok" | "rate_missing" | "no_method" };

const optionalNumber = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));

export function installmentRate(method: PaymentMethodRates, cardInstallments: number | null | undefined): number | null {
  const k = cardInstallments || 1;
  return k === 1 ? optionalNumber(method.fee_percent) : optionalNumber(method.installment_fees?.[String(k)]);
}

/** Valor de cada parcela, como no financeiro: a última leva os centavos que faltam para fechar o total. */
export function installmentAmounts(total: number, percents: number[]): number[] {
  const cents = percents.map(p => Math.round(roundedMoney(divide(multiply(decimal(total), decimal(p || 0)), decimal(100))) * 100));
  if (percents.length > 1 && Math.abs(percents.reduce((s, p) => s + (p || 0), 0) - 100) < 1e-6)
    cents[cents.length - 1] = Math.round(total * 100) - cents.slice(0, -1).reduce((s, c) => s + c, 0);
  return cents.map(c => c / 100);
}

export function proposalPaymentFees(total: number, installments: InstallmentFeeInput[], methods: PaymentMethodRates[]) {
  let atmosFees = 0, clientSurcharges = 0, missingRates = 0, undefinedPayer = 0;
  const lines: InstallmentFee[] = installments.map(inst => {
    const amount = roundedMoney(divide(multiply(decimal(total), decimal(inst.percent || 0)), decimal(100)));
    const method = inst.payment_method_id ? methods.find(m => m.id === inst.payment_method_id) : undefined;
    if (!method) return { amount, rate: null, fee: null, amountDue: amount, status: "no_method" as const };
    const rate = installmentRate(method, inst.card_installments);
    let fee = 0;
    if (rate === null) missingRates += 1;
    else fee = roundedMoney(add(divide(multiply(decimal(amount), decimal(rate)), decimal(100)), decimal(optionalNumber(method.fee_fixed) ?? 0)));
    if (inst.fee_payer === "client") clientSurcharges = moneySum(clientSurcharges, fee);
    else { atmosFees = moneySum(atmosFees, fee); if (!inst.fee_payer) undefinedPayer += 1; }
    return { amount, rate, fee, amountDue: inst.fee_payer === "client" ? moneySum(amount, fee) : amount, status: rate === null ? "rate_missing" as const : "ok" as const };
  });
  return { atmosFees, clientSurcharges, missingRates, undefinedPayer, lines };
}
