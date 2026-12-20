import { useEffect, useMemo, useState } from 'react'
import { CartContext } from './cartContextValue'

const STORAGE_KEY = 'tickety-customer-cart'

function readStoredCart() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => readStoredCart())

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    } catch {
      // Ignore storage quota errors
    }
  }, [items])

  const addItem = (eventItem, quantity = 1, selectedPackage = null) => {
    const publicId = eventItem.publicId || eventItem.slug || eventItem._id
    if (!publicId) return
    const qtyToAdd = Math.max(1, Number(quantity) || 1)
    const chosenPkg =
      selectedPackage ||
      eventItem.packages?.[0] ||
      eventItem.ticketTypes?.[0] ||
      null
    const basePrice = Number(chosenPkg?.price ?? eventItem.ticketPrice ?? 0)
    const discountPct = Number(eventItem.specialDiscountPercent || 0)
    const effectivePrice =
      !selectedPackage && eventItem.discountedPrice !== undefined
        ? Number(eventItem.discountedPrice)
        : basePrice > 0 && discountPct > 0
          ? Math.round(basePrice * (1 - discountPct / 100) * 100) / 100
          : basePrice
    const packageId = String(chosenPkg?._id || '')
    const packageName = chosenPkg?.name || 'Standard'

    setItems((prev) => {
      const existing = prev.find((i) => i.publicId === publicId && String(i.packageId || '') === packageId)
      if (existing) {
        return prev.map((i) =>
          i.publicId === publicId && String(i.packageId || '') === packageId
            ? { ...i, quantity: Math.min(20, i.quantity + qtyToAdd), unitPrice: effectivePrice }
            : i,
        )
      }
      const otherVariant = prev.find((i) => i.publicId === publicId)
      const nextEntry = {
        eventId: eventItem._id,
        publicId,
        title: eventItem.title || 'Event Pass',
        city: eventItem.city || 'India',
        coverImage: eventItem.coverImage || eventItem.featuredImage || eventItem.images?.[0] || '',
        unitPrice: effectivePrice,
        originalPrice: basePrice,
        discountPercent: discountPct,
        offerLabel: eventItem.specialOfferLabel || '',
        availableSeats: Number(chosenPkg?.availableSeats ?? eventItem.availableSeats ?? 20),
        packageId,
        packageName,
        quantity: Math.min(20, qtyToAdd),
      }
      if (otherVariant) {
        return prev.map((i) => (i.publicId === publicId ? nextEntry : i))
      }
      return [...prev, nextEntry]
    })
  }

  const updateQuantity = (publicId, nextQty) => {
    const qty = Number(nextQty)
    if (!Number.isFinite(qty) || qty <= 0) {
      setItems((prev) => prev.filter((i) => i.publicId !== publicId))
      return
    }
    setItems((prev) =>
      prev.map((i) =>
        i.publicId === publicId
          ? { ...i, quantity: Math.min(20, Math.max(1, Math.floor(qty))) }
          : i,
      ),
    )
  }

  const removeItem = (publicId) => {
    setItems((prev) => prev.filter((i) => i.publicId !== publicId))
  }

  const clearCart = () => setItems([])

  const value = useMemo(() => {
    const totalCount = items.reduce((sum, item) => sum + (item.quantity || 1), 0)
    const subtotal =
      Math.round(
        items.reduce((sum, item) => sum + Number(item.unitPrice || 0) * (item.quantity || 1), 0) *
          100,
      ) / 100
    return {
      items,
      totalCount,
      subtotal,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    }
  }, [items])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}
