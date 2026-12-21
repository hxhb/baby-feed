import { Button, Image, Input, Picker, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import type { ActionProps, BlockProps, FieldProps, SelectProps, IconProps } from '@shared/ui/controls'

export function Icon({ name, size, className }: IconProps) {
  const dimension = `${size * 2}rpx`
  return <Image src={`/assets/ui/${name}.png`} className={className} style={{ width: dimension, height: dimension, flexShrink: 0 }} />
}

export function Box({ children, className }: BlockProps) {
  return <View className={className}>{children}</View>
}

export function Label({ children, className }: BlockProps) {
  return <Text className={className}>{children}</Text>
}

export function Action({ children, className, disabled, selected, label, onClick }: ActionProps) {
  return <Button className={`bf-button ${className ?? ''}`} aria-label={label} aria-pressed={selected}
    disabled={disabled} onClick={onClick}>{children}</Button>
}

export function Field({ label, value, onChange, disabled, placeholder, maxLength, maxDate, onSubmit }: FieldProps) {
  return (
    <View className='bf-field'>
      <Text className='bf-label'>{label}</Text>
      {maxDate ? (
        <Picker mode='date' disabled={disabled} value={value || maxDate} end={maxDate} onChange={event => onChange(event.detail.value)}>
          <View className='bf-input bf-row'>{value || placeholder}</View>
        </Picker>
      ) : (
        <Input className='bf-input' aria-label={label} value={value} disabled={disabled} maxlength={maxLength}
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
