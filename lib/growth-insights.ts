import type { GuideReport } from './guide-service.ts'

type Recent = NonNullable<GuideReport['recent']>

export function feedingRecordText(recent: Recent) {
  if (recent.feedingDays == null) return '查看近 7 天喂养记录'
  if (!recent.feedingDays) return '近 7 天暂无喂养记录'
  const details = [
    `近 7 天有 ${recent.feedingDays} 天记录`,
    recent.nursingCount && `亲喂 ${recent.nursingCount} 次`,
    recent.milkMl ? `瓶喂 ${recent.milkMl} ml（${recent.bottleDays} 天有量）` : recent.bottleCount && '瓶喂未记量',
    recent.solidMeals && `辅食 ${recent.solidMeals} 次`,
  ]
  return details.filter(Boolean).join(' · ')
}

export function feedingObservation(recent: Recent) {
  if (recent.feedingDays == null) return '当前资料不含喂养记录覆盖天数，请在时间轴核对。'
  if (!recent.feedingDays) return '可从下一次喂养开始记录。没有记录不代表没有喂养。'
  if (recent.measuredBottleCount < recent.bottleCount) return '部分瓶喂没有填写奶量，合计只包含已填的量。亲喂不折算成毫升。'
  if (recent.nursingCount) return '亲喂只统计次数和时长，不能根据瓶喂量判断总摄入。'
  if (!recent.milkDays) return '这段时间只记录了辅食，不能据此判断喝奶情况。'
  return '这里只汇总已记录的瓶喂量，不代表宝宝需要达到的目标。'
}
