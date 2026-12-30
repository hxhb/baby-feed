import { Button, Image, Input, Picker, ScrollView, Text, Textarea, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import type { ActionProps, BlockProps, FieldProps, SelectProps, IconProps, DateTimeProps } from '@shared/ui/controls'
import { getBeijingNow } from '@shared/time'

export function Icon({ name, size, className, tone }: IconProps) {
  const dimension = `${size * 2}rpx`
  const file = tone ? `${name}-${tone}` : name
  return <Image src={`/assets/ui/${file}.png`} className={className} style={{ width: dimension, height: dimension, flexShrink: 0, display: 'block' }} />
}

export function Box({ children, className }: BlockProps) {
  return <View className={className}>{children}</View>
}

export function ScrollArea({ children, className }: BlockProps) {
  return <ScrollView scrollY className={className}>{children}</ScrollView>
}

export function Label({ children, className }: BlockProps) {
  return <Text className={className}>{children}</Text>
}

export function Action({ children, className, disabled, selected, label, onClick }: ActionProps) {
  return <Button className={`bf-button ${className ?? ''}`} aria-label={label} aria-pressed={selected}
    disabled={disabled} onClick={onClick}>{children}</Button>
}

export function DateTimeField({ label, value, onChange, disabled }: DateTimeProps) {
  const [date, time] = (value || getBeijingNow()).split('T')
  return <View className='bf-field'>
    <Text className='bf-label'>{label}</Text>
    <View className='bf-grid'>
      <Picker mode='date' value={date} disabled={disabled} onChange={event => onChange(`${event.detail.value}T${time}`)}>
        <View className='bf-input bf-row'>{date}</View>
      </Picker>
      <Picker mode='time' value={time} disabled={disabled} onChange={event => onChange(`${date}T${event.detail.value}`)}>
        <View className='bf-input bf-row'>{time}</View>
      </Picker>
    </View>
  </View>
}

export function Field({ label, value, onChange, disabled, placeholder, maxLength, maxDate, onSubmit, keyboard, multiline }: FieldProps) {
  return (
    <View className='bf-field'>
      <Text className='bf-label'>{label}</Text>
      {multiline ? <Textarea className='bf-input bf-textarea' value={value} disabled={disabled} maxlength={maxLength}
        placeholder={placeholder} onInput={event => onChange(event.detail.value)} /> : maxDate ? (
        <Picker mode='date' disabled={disabled} value={value || maxDate} end={maxDate} onChange={event => onChange(event.detail.value)}>
          <View className='bf-input bf-row'>{value || placeholder}</View>
        </Picker>
      ) : (
        <Input className='bf-input' type={keyboard ?? 'text'} aria-label={label} value={value} disabled={disabled} maxlength={maxLength}
          placeholder={placeholder} onInput={event => onChange(event.detail.value)} onConfirm={onSubmit} />
      )}
    </View>
  )
}

export function Choice({ label, options, index, onChange, disabled }: SelectProps) {
  return (
    <Picker mode='selector' disabled={disabled} range={[...options]} value={index}
      onChange={event => onChange(Number(event.detail.value))}>
      <View className='bf-button' aria-label={label}>{options[index]} ﹀</View>
    </Picker>
  )
}

export async function confirmAction(title: string, description: string) {
  return (await Taro.showModal({ title, content: description })).confirm
}

export function Feedback({ children, error }: BlockProps & { error?: boolean }) {
  return <View className={error ? 'bf-error' : 'bf-notice'}>{children}</View>
}
