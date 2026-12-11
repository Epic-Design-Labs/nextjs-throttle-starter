"use client"

import { useSyncExternalStore } from "react"
import {
  subscribeToConsent,
  getConsentSnapshot,
  getServerConsentSnapshot,
  type ConsentStatus,
} from "./consent"

/**
 * The visitor's current consent, kept in step across every component.
 *
 * `useSyncExternalStore` rather than `useState` in an effect: consent is
 * external state the server cannot know, the server snapshot is "unknown",
 * and React keeps the banner and the script loader from ever disagreeing
 * about it.
 */
export function useConsent(): ConsentStatus {
  return useSyncExternalStore(
    subscribeToConsent,
    getConsentSnapshot,
    getServerConsentSnapshot
  )
}
