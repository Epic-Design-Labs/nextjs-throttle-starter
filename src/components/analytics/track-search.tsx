"use client"

import { useEffect } from "react"
import { track } from "@/lib/analytics"

/**
 * Reports that a search happened, and how many results it found.
 *
 * The QUERY IS NOT SENT, and this component takes no query prop so it
 * cannot be. Shoppers type names, email addresses and order numbers into a
 * search box; forwarding that to a third party puts personal data in
 * somebody else's logs, from a field nobody thinks of as a form. A fork that
 * decides it wants the text should have to add it deliberately, not inherit
 * it.
 *
 * `resultCount` is the signal worth having anyway: a run of searches
 * returning zero is a catalog gap, and it does not need the words.
 *
 * A client island because the search page renders on the server.
 */
export function TrackSearch({ resultCount }: { resultCount: number }) {
  useEffect(() => {
    track({ name: "search", resultCount })
  }, [resultCount])

  return null
}
