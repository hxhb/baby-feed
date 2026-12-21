import { useEffect, useState } from 'react'
import { Button, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { DayPanel } from '@shared/ui/DashboardDay'
import { BabyHeader as Profile } from '@shared/ui/BabyHeader'
import { QuickRecordPanel, RecordIcon } from '@shared/ui/QuickRecords'
import { RecordComposer, TimerPill, type RecordTarget } from '@shared/ui/RecordComposer'
import { Action, Icon } from '@platform/ui'
import { DEFAULT_QUICK_RECORD_KEYS, type QuickRecordKey } from '@shared/quick-records'
import { quickRecordSettings } from '@shared/quick-record-client'
import { switchSide, type SleepTimer } from '@shared/record-timer'
import type { Household } from '@shared/family'
import { BabyActions, BabyHeader, Brand } from '@/components/Household'
import { useHousehold } from '@/hooks/useHousehold'
import { apiRequest, errorMessage } from '@/services/api'
import { breastStorage } from '@/services/record-storage'
import { getSession, getSessionVersion } from '@/services/storage'
import './index.scss'

function HomeRecords({ household, choose, refresh }: {
  household: Household; choose: (id: string) => void; refresh: () => Promise<void>
}) {
  const baby = household.current!
  const writable = baby.role === 'OWNER' || baby.role === 'EDITOR'
  const [version] = useState(getSessionVersion)
  const [keys, setKeys] = useState<readonly QuickRecordKey[]>(DEFAULT_QUICK_RECORD_KEYS)
  const [target, setTarget] = useState<RecordTarget>()
  const [collapsed, setCollapsed] = useState(false)
  const [storage] = useState(() => breastStorage(household.user.id, baby.id))
  const [breast, setBreast] = useState(storage.read)
  const [revision, setRevision] = useState(0)
  const [warning, setWarning] = useState('')
  useEffect(() => {
    if (!writable) return
    let active = true
    quickRecordSettings(apiRequest).then(items => {
      if (active) setKeys(items)
    }).catch(() => {
      if (active) setWarning('快捷记录配置读取失败，暂时显示默认项目。')
    })
    return () => { active = false }
  }, [writable])

  function open(next: RecordTarget) {
    if (!writable || version !== getSessionVersion() || getSession()?.user.id !== household.user.id) return
    setTarget(next)
  }
  function persist(next: typeof breast) {
    if (!next) setBreast(null)
    storage.write(next)
    if (next) setBreast(next)
  }
  function saved(message: string) {
    setTarget(undefined)
    setRevision(value => value + 1)
    void Taro.showToast({ title: message, icon: 'none' })
  }
  const customize = () => Taro.navigateTo({ url: '/pages/quick-records/index' })
  return (
    <DayPanel key={revision} babyId={baby.id} request={apiRequest}
      header={<Profile babies={household.babies} current={baby} choose={choose} />}
      recordIcon={type => <RecordIcon type={type} />}
      onWake={writable ? () => open('wake') : undefined}>
      {writable ? day => {
        const ongoing = day.summary.activeOngoingSleep
        const sleep: SleepTimer | null = ongoing
          ? { kind: 'sleep', babyId: baby.id, recordId: ongoing.id, startedAt: Date.parse(ongoing.startTime) } : null
        const timer = breast || sleep
        return <>
          <QuickRecordPanel keys={keys} onSelect={key => open(key === 'GROUP_MEMO' ? 'MEMO' : key)}
            customize={<Action className="bf-customize" onClick={customize}><Icon name="SlidersHorizontal" size={12} />自定义</Action>} />
          {warning && <Text className='muted'>{warning}</Text>}
          {!target && <View className='record-tools'>
            <Button className='record-add' aria-label='添加记录' onClick={() => open('all')}>＋</Button>
            {timer && <TimerPill key={timer.kind} timer={timer} collapsed={collapsed} onCollapse={setCollapsed}
              open={() => open(breast ? 'BREAST_MILK' : 'SLEEP')} finish={() => open(breast ? 'finish-breast' : 'wake')} changeSide={() => {
              try { if (breast) persist(switchSide(breast)) } catch (failure) { setWarning(errorMessage(failure)) }
            }} />}
          </View>}
          {target && <View className='record-backdrop' catchMove>
            <RecordComposer baby={baby} target={target} breast={breast} sleep={sleep}
              request={apiRequest} setBreast={persist} saved={saved} close={() => {
                setTarget(undefined)
                if (sleep) void refresh()
              }} />
          </View>}
        </>
      } : null}
    </DayPanel>
  )
}

export default function HomePage() {
  const state = useHousehold()
  const current = state.household?.current
  return (
    <View className='page home-page'>
      {!current && <Brand />}
      {!state.loading && current && state.household
        ? <HomeRecords key={`${state.household.user.id}:${current.id}`} household={state.household} choose={state.choose} refresh={state.refresh} />
        : <BabyHeader state={state} />}
      {Boolean(state.household?.babies.length) && !current && <BabyActions />}
    </View>
  )
}
