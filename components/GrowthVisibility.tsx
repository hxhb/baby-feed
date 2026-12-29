'use client'

import { createContext, useContext } from 'react'

export const GrowthVisibility = createContext(true)
export const useGrowthVisibility = () => useContext(GrowthVisibility)
