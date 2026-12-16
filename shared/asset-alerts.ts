import Decimal from "decimal.js";
import { roundDecimal } from "./domain/decimal";

export type AlertStatus = "off" | "armed" | "triggered";
export type AlertSide = "stop" | "target";
export type AlertAction = "keep" | "off" | "arm";

export interface AlertValues {
  quantity: string | null;
  cost: string | null;
  riskPercent: string | null;
  rewardRatio: string;
  stop: string | null;
  target: string | null;
}

export interface AssetAlertSettings extends AlertValues {
  stopStatus: AlertStatus;
  targetStatus: AlertStatus;
}
export type AlertInput = AlertValues & {
  stopAction: AlertAction;
  targetAction: AlertAction;
};

export function calculateAlertLevels(
  cost: string,
  riskPercent: string,
  rewardRatio = "3",
) {
  if (
    ![cost, riskPercent, rewardRatio].every((value) =>
      /^\d{1,24}(?:\.\d{1,16})?$/.test(value),
    )
  )
    return null;
  const base = new Decimal(cost);
  const percent = new Decimal(riskPercent);
  const reward = new Decimal(rewardRatio);
  if (!base.gt(0) || !percent.gt(0) || !percent.lt(100) || !reward.gt(0))
    return null;
  const loss = base.times(percent).div(100);
  const stop = roundDecimal(base.minus(loss).toFixed());
  const target = roundDecimal(base.plus(loss.times(reward)).toFixed());
  return new Decimal(stop).gt(0) && base.gt(stop) && base.lt(target)
    ? { stop, target }
    : null;
}
