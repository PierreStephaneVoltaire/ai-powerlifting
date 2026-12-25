const KG_TO_LB = 2.20462
const LB_TO_KG = 1 / KG_TO_LB
const KM_TO_MI = 0.621371

export const distanceUnit = (unit: 'kg' | 'lb'): 'km' | 'mi' => unit === 'lb' ? 'mi' : 'km'

export const kmToMi = (km: number): number => Number((km * KM_TO_MI).toFixed(2))

export const miToKm = (mi: number): number => Number((mi / KM_TO_MI).toFixed(2))

export const toDisplayDistance = (km: number, unit: 'kg' | 'lb'): number => unit === 'lb' ? kmToMi(km) : Number(km.toFixed(2))

export const fromDisplayDistance = (distance: number, unit: 'kg' | 'lb'): number => unit === 'lb' ? miToKm(distance) : distance

export const formatDisplayDistance = (km: number, unit: 'kg' | 'lb'): string => `${toDisplayDistance(km, unit)} ${distanceUnit(unit)}`

export const kgToLb = (kg: number): number =>
  Number((kg * KG_TO_LB).toFixed(2))

export const lbToKg = (lb: number): number =>
  lb * LB_TO_KG

export const fromDisplayBodyweight = (value: number, unit: 'kg' | 'lb'): number =>
  unit === 'lb' ? value * LB_TO_KG : value

export const toDisplayBodyweight = (kg: number, unit: 'kg' | 'lb'): number =>
  Number((unit === 'lb' ? kg * KG_TO_LB : kg).toFixed(2))

export const toDisplayUnit = (kg: number, unit: 'kg' | 'lb'): number =>
  unit === 'lb' ? kgToLb(kg) : Math.round(kg * 10) / 10

export const formatDisplayWeight = (kg: number, unit: 'kg' | 'lb'): string =>
  unit === 'lb' ? String(toDisplayUnit(kg, unit)) : toDisplayUnit(kg, unit).toFixed(1)

export const formatBodyweight = (kg: number, unit: 'kg' | 'lb'): string =>
  String(toDisplayBodyweight(kg, unit))

export const displayBodyweight = (kg: number, unit: 'kg' | 'lb'): string =>
  `${formatBodyweight(kg, unit)} ${unit}`

export const displayWeight = (kg: number, unit: 'kg' | 'lb'): string =>
  `${toDisplayUnit(kg, unit)} ${unit}`

export const fromDisplayUnit = (value: number, unit: 'kg' | 'lb'): number =>
  unit === 'lb' ? lbToKg(value) : value

export const roundToNearest = (value: number, increment: number = 2.5): number =>
  Math.round(value / increment) * increment
