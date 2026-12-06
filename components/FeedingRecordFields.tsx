'use client'

import QuickPillGroup from '@/components/QuickPillGroup'
import { type BreastMode, type FeedingFieldValues, type FeedingType, getQuickFeedingAmounts } from '@/lib/feeding-records'

interface FeedingFieldSetters {
  setType: (value: FeedingType) => void
  setBreastMode: (value: BreastMode) => void
  setLeftBreastDuration: (value: string) => void
  setRightBreastDuration: (value: string) => void
  setBreastMilkAmount: (value: string) => void
  setFormulaAmount: (value: string) => void
  setSolidFoodName: (value: string) => void
  setSolidFoodAmount: (value: string) => void
}

interface Props {
  type: FeedingType
  breastMode: BreastMode
  values: FeedingFieldValues
  setters: FeedingFieldSetters
  mode?: 'create' | 'edit'
}

const QUICK_BREAST_DURATIONS = [5, 10, 15, 20]

const breastDurationOptions = QUICK_BREAST_DURATIONS.map(min => ({
  label: String(min),
  value: String(min),
  ariaLabel: `${min} 分钟`,
}))

const toAmountOptions = (amounts: number[]) =>
  amounts.map(amount => ({
    label: `${amount}ml`,
    value: String(amount),
    ariaLabel: `${amount} 毫升`,
  }))

export default function FeedingRecordFields({
  type,
  breastMode,
  values,
  setters,
  mode = 'create',
}: Props) {
  const cardClassName = mode === 'create' ? 'rounded-2xl bg-orange-50/40 border border-orange-100/70 p-3' : ''
  const quickAmounts = getQuickFeedingAmounts(type)
  const canSwitchBreastMode = mode !== 'edit'
  const fieldClassName =
    'w-full rounded-xl border border-orange-200/80 bg-white px-3 py-2.5 text-sm text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100'

  const applyQuickAmount = (value: number) => {
    const formatted = String(value)
    if (type === 'FORMULA') {
      setters.setFormulaAmount(formatted)
      return
    }

    if (type === 'BREAST_MILK_BOTTLE') {
      setters.setBreastMilkAmount(formatted)
    }
  }

  if (type === 'BREAST_MILK' || type === 'BREAST_MILK_BOTTLE') {
    return (
      <div className="space-y-3">
        {canSwitchBreastMode && (
          <div className="flex gap-1.5 rounded-2xl border border-orange-100/70 bg-orange-50/70 p-1">
            <button
              type="button"
              onClick={() => {
                setters.setBreastMode('direct')
                setters.setType('BREAST_MILK')
              }}
              className={`mobile-touch-target flex-1 rounded-xl px-3 py-2 text-sm font-medium transition ${
                breastMode === 'direct'
                  ? 'bg-pink-500 text-white shadow-sm'
                  : 'text-stone-600 hover:bg-white/70'
              }`}
            >
              亲喂
            </button>
            <button
              type="button"
              onClick={() => {
                setters.setBreastMode('bottle')
                setters.setType('BREAST_MILK_BOTTLE')
              }}
              className={`mobile-touch-target flex-1 rounded-xl px-3 py-2 text-sm font-medium transition ${
                breastMode === 'bottle'
                  ? 'bg-pink-500 text-white shadow-sm'
                  : 'text-stone-600 hover:bg-white/70'
              }`}
            >
              瓶喂
            </button>
          </div>
        )}

        {breastMode === 'direct' ? (
          <div className="grid grid-cols-2 gap-2.5">
            <div className={cardClassName}>
              <label className="mb-1.5 block text-xs font-medium text-stone-500">
                左侧 · 分钟
              </label>
              <QuickPillGroup
                label="左侧亲喂时长快捷选择"
                options={breastDurationOptions}
                activeValue={values.leftBreastDuration}
                onSelect={setters.setLeftBreastDuration}
                className="mb-2"
              />
              <input
                type="number"
                inputMode="numeric"
                value={values.leftBreastDuration}
                onChange={(e) => setters.setLeftBreastDuration(e.target.value)}
                min="0"
                className={fieldClassName}
                placeholder="10"
              />
            </div>
            <div className={cardClassName}>
              <label className="mb-1.5 block text-xs font-medium text-stone-500">
                右侧 · 分钟
              </label>
              <QuickPillGroup
                label="右侧亲喂时长快捷选择"
                options={breastDurationOptions}
                activeValue={values.rightBreastDuration}
                onSelect={setters.setRightBreastDuration}
                className="mb-2"
              />
              <input
                type="number"
                inputMode="numeric"
                value={values.rightBreastDuration}
                onChange={(e) => setters.setRightBreastDuration(e.target.value)}
                min="0"
                className={fieldClassName}
                placeholder="10"
              />
            </div>
          </div>
        ) : (
          <div className={cardClassName}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <label className="text-sm font-medium text-stone-700">
                母乳量（毫升）
              </label>
              <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-stone-500">
                快捷填入
              </span>
            </div>
            <QuickPillGroup
              label="母乳量快捷选择"
              options={toAmountOptions(quickAmounts)}
              activeValue={values.breastMilkAmount}
              onSelect={value => applyQuickAmount(Number(value))}
              className="mb-2"
            />
            <input
              type="number"
              inputMode="decimal"
              value={values.breastMilkAmount}
              onChange={(e) => setters.setBreastMilkAmount(e.target.value)}
              min="0"
              step="5"
              className={fieldClassName}
              placeholder="例如：60"
            />
          </div>
        )}
      </div>
    )
  }

  if (type === 'SOLID_FOOD') {
    return (
      <div className={mode === 'create' ? 'grid gap-2.5 sm:grid-cols-2' : 'space-y-3'}>
        <div className={mode === 'create' ? 'rounded-2xl bg-stone-50/70 p-3' : ''}>
          <label className="mb-1.5 block text-sm font-medium text-stone-700">
            辅食名称
          </label>
          <input
            type="text"
            value={values.solidFoodName}
            onChange={(e) => setters.setSolidFoodName(e.target.value)}
            className={`w-full rounded-xl border border-stone-200/80 px-3 py-2.5 text-sm text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100`}
            placeholder="例如：米粉、南瓜泥、蛋黄"
          />
        </div>
        <div className={mode === 'create' ? 'rounded-2xl bg-stone-50/70 p-3' : ''}>
          <label className="mb-1.5 block text-sm font-medium text-stone-700">
            辅食量（可选）
          </label>
          <input
            type="text"
            value={values.solidFoodAmount}
            onChange={(e) => setters.setSolidFoodAmount(e.target.value)}
            className={`w-full rounded-xl border border-stone-200/80 px-3 py-2.5 text-sm text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100`}
            placeholder="例如：半碗、30g"
          />
        </div>
      </div>
    )
  }

  return (
    <div className={cardClassName}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <label className="text-sm font-medium text-stone-700">
          奶粉量（毫升）
        </label>
        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-stone-500">
          快捷填入
        </span>
      </div>
      <QuickPillGroup
        label="奶粉量快捷选择"
        options={toAmountOptions(quickAmounts)}
        activeValue={values.formulaAmount}
        onSelect={value => applyQuickAmount(Number(value))}
        className="mb-2"
      />
      <input
        type="number"
        inputMode="decimal"
        value={values.formulaAmount}
        onChange={(e) => setters.setFormulaAmount(e.target.value)}
        min="0"
        step="5"
        className={fieldClassName}
        placeholder="例如：60"
      />
    </div>
  )
}
