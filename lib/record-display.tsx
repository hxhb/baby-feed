import {
  Droplets,
  Milk,
  Pill,
  Scale,
  Thermometer,
  Ruler,
  Syringe,
  Baby as BabyIcon,
  FilePenLine,
  Moon,
  UtensilsCrossed,
  SmilePlus,
} from 'lucide-react'
export * from '@/lib/record-text'

/**
 * Get the icon element for a given record type
 */
export function getRecordIcon(type: string, size: number = 20) {
  switch (type) {
    case 'BREAST_MILK':
      return <Droplets size={size} className="text-pink-500" />
    case 'BREAST_MILK_BOTTLE':
      return <Milk size={size} className="text-pink-600" />
    case 'FORMULA':
      return <Milk size={size} className="text-brand-500" />
    case 'AD_VITAMIN':
      return <Pill size={size} className="text-orange-500" />
    case 'CUSTOM':
      return <FilePenLine size={size} className="text-clay-500" />
    case 'WEIGHT':
      return <Scale size={size} className="text-emerald-500" />
    case 'HEIGHT':
      return <Ruler size={size} className="text-sage-500" />
    case 'TEMPERATURE':
      return <Thermometer size={size} className="text-red-500" />
    case 'MEDICATION':
      return <Pill size={size} className="text-clay-500" />
    case 'VACCINE':
      return <Syringe size={size} className="text-sage-600" />
    case 'TOOTH_ERUPTION':
      return <SmilePlus size={size} className="text-emerald-500" />
    case 'DIAPER':
      return <BabyIcon size={size} className="text-amber-500" />
    case 'SLEEP':
      return <Moon size={size} className="text-plum-500" />
    case 'SOLID_FOOD':
      return <UtensilsCrossed size={size} className="text-orange-500" />
    default:
      return null
  }
}
