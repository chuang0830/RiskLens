import Decimal from "decimal.js";
import { roundDecimal } from "./decimal";

const Money = Decimal.clone({ precision: 40 });
// Inventory addition and subtraction must retain small fractional fills.
const Units = Decimal.clone({ precision: 512 });
const decimalPattern = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

export interface PositionSnapshot {
  quantity: string;
  costBasis: string;
  averageCost: string | null;
  realizedGrossPnl: string;
}

interface PositionTrade {
  side: "BUY" | "SELL";
  quantity: string;
  price: string;
  fee?: string;
  includeBuyFeeInCost?: boolean;
  tax?: string;
}

type PositionResult =
  | {
      ok: true;
      position: PositionSnapshot;
      trade: Omit<PositionTrade, "fee" | "tax"> & {
        fee: string | null;
        tax: string | null;
      };
      realizedGrossPnlDelta: string;
    }
  | {
      ok: false;
      code: "INVALID_TRADE" | "INSUFFICIENT_QUANTITY" | "POSITION_CLOSED";
    };

function readAmount(raw: string): Decimal | null {
  if (raw.length > 100 || !decimalPattern.test(raw)) return null;
  const amount = new Money(raw);
  return amount.sd() <= 40 ? amount : null;
}

// A null snapshot starts a new position. Later snapshots come from this ledger calculation.
export function applyPositionTrade(
  current: Readonly<PositionSnapshot> | null,
  input: Readonly<PositionTrade>,
): PositionResult {
  const quantity = readAmount(input.quantity);
  const price = readAmount(input.price);
  const fee = input.fee === undefined ? null : readAmount(input.fee);
  const tax = input.tax === undefined ? null : readAmount(input.tax);

  if (
    !quantity?.gt(0) ||
    !price?.gt(0) ||
    (input.fee !== undefined && fee === null) ||
    (input.tax !== undefined && tax === null)
  ) {
    return { ok: false, code: "INVALID_TRADE" };
  }

  const previousQuantity = new Units(current?.quantity ?? "0");
  if (current && previousQuantity.isZero()) {
    return { ok: false, code: "POSITION_CLOSED" };
  }
  if (input.side === "SELL" && quantity.gt(previousQuantity)) {
    return { ok: false, code: "INSUFFICIENT_QUANTITY" };
  }

  const previousCost = new Money(current?.costBasis ?? "0");
  const grossValue = quantity.times(price);
  let remainingQuantity: Decimal;
  let remainingCost: Decimal;
  let realized = new Money(0);
  let averageCost: string | null;

  if (input.side === "BUY") {
    remainingQuantity = previousQuantity.plus(quantity);
    remainingCost = previousCost
      .plus(grossValue)
      .plus(input.includeBuyFeeInCost ? (fee ?? 0) : 0);
    averageCost = remainingCost.div(remainingQuantity).toFixed();
  } else {
    remainingQuantity = previousQuantity.minus(quantity);
    const closed = remainingQuantity.isZero();
    // Closing consumes any rounding remainder in the carrying cost.
    const releasedCost = closed
      ? previousCost
      : previousCost.times(quantity).div(previousQuantity);
    remainingCost = previousCost.minus(releasedCost);
    averageCost = closed ? null : (current?.averageCost ?? null);
    realized = grossValue.minus(releasedCost);
  }

  return {
    ok: true,
    position: {
      quantity: remainingQuantity.toFixed(),
      costBasis: remainingCost.toFixed(),
      averageCost,
      realizedGrossPnl: new Money(current?.realizedGrossPnl ?? "0")
        .plus(realized)
        .toFixed(),
    },
    trade: {
      side: input.side,
      quantity: quantity.toFixed(),
      price: price.toFixed(),
      fee: fee?.toFixed() ?? null,
      tax: tax?.toFixed() ?? null,
    },
    realizedGrossPnlDelta: realized.toFixed(),
  };
}

export function solvePositionAddition(
  position: Readonly<PositionSnapshot>,
  input: { fixed: "price" | "quantity"; amount: string; targetAverage: string },
) {
  const amount = readAmount(input.amount);
  const target = readAmount(input.targetAverage);
  if (!amount?.gt(0) || !target?.gt(0)) {
    return { ok: false, code: "INVALID_TRADE" } as const;
  }

  const desiredAverage = new Units(target);
  const currentQuantity = new Units(position.quantity);
  const fixedAmount = new Units(amount);
  // Extra cost required for the original units to have the desired average.
  const costDifference = desiredAverage
    .times(currentQuantity)
    .minus(position.costBasis);
  const priceDifference = fixedAmount.minus(desiredAverage);
  const solveQuantity = input.fixed === "price";
  if (solveQuantity && priceDifference.isZero()) {
    return {
      ok: false,
      code: costDifference.isZero() ? "ADD_NOT_UNIQUE" : "ADD_NO_SOLUTION",
    } as const;
  }
  const solution = solveQuantity
    ? costDifference.div(priceDifference)
    : desiredAverage.plus(costDifference.div(fixedAmount));
  if (!solution.gt(0)) return { ok: false, code: "ADD_NO_SOLUTION" } as const;

  const rounded = roundDecimal(solution.toFixed());
  if (rounded === "0")
    return { ok: false, code: "ADD_BELOW_PRECISION" } as const;
  return {
    ok: true,
    trade: {
      side: "BUY",
      quantity: solveQuantity ? rounded : input.amount,
      price: solveQuantity ? input.amount : rounded,
    },
    rounded: !solution.eq(rounded),
  } as const;
}

export function solvePositionReduction(
  position: Readonly<PositionSnapshot>,
  input: { currentPrice: string; riskBudget: string },
  stop: string,
) {
  const price = readAmount(input.currentPrice);
  const budget = readAmount(input.riskBudget);
  if (!price?.gt(0) || !budget)
    return { ok: false, code: "INVALID_TRADE" } as const;
  const distance = new Units(price).minus(stop);
  if (!distance.gt(0)) return { ok: false, code: "STOP_REACHED" } as const;

  const current = new Units(position.quantity);
  const riskBefore = current.times(distance);
  const excess = Units.max(0, riskBefore.minus(budget));
  // Round the sale up so the remaining risk stays inside the budget.
  const quantity = excess.div(distance).toDecimalPlaces(2, Units.ROUND_UP);
  const remaining = current.minus(quantity);
  if (
    remaining.lt(0) ||
    (quantity.gt(0) &&
      remaining.gt(0) &&
      roundDecimal(remaining.toFixed()) === "0")
  ) {
    return { ok: false, code: "REDUCTION_PRECISION" } as const;
  }

  return {
    ok: true,
    trade: quantity.isZero()
      ? null
      : {
          side: "SELL" as const,
          quantity: quantity.toFixed(),
          price: input.currentPrice,
        },
    reduction: {
      quantity: quantity.toFixed(),
      riskBefore: roundDecimal(riskBefore.toFixed()),
      riskAfter: roundDecimal(remaining.times(distance).toFixed()),
    },
  } as const;
}

export function simulatePositionTrade(
  current: Readonly<PositionSnapshot>,
  trade: Readonly<PositionTrade> | null,
  levels: { stop: string; target: string },
) {
  const result = trade ? applyPositionTrade(current, trade) : null;
  if (result && !result.ok) return result;

  function measure(position: Readonly<PositionSnapshot>) {
    const quantity = new Money(position.quantity);
    const cost = new Money(position.costBasis);
    const stopPnl = quantity.times(levels.stop).minus(cost);

    return {
      quantity: position.quantity,
      averageCost: position.averageCost,
      stopRisk: Money.max(0, stopPnl.negated()).toFixed(),
      stopPnl: stopPnl.toFixed(),
      targetPnl: quantity.times(levels.target).minus(cost).toFixed(),
    };
  }

  return {
    ok: true,
    before: measure(current),
    after: measure(result?.position ?? current),
    realizedGrossPnlDelta: result?.realizedGrossPnlDelta ?? "0",
  } as const;
}
