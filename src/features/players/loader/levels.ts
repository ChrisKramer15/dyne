/** Affiliated levels by MLB Stats API sportId: MLB, Triple-A, Double-A, High-A, Single-A, Rookie. */
export const AFFILIATED_SPORT_IDS = [1, 11, 12, 13, 14, 16] as const

export type SportId = (typeof AFFILIATED_SPORT_IDS)[number]

export type StatGroup = 'hitting' | 'pitching'

/** Completed seasons without an affiliated game after which a player is inactive. */
export const INACTIVITY_THRESHOLD = 3

export function isAffiliated(sportId: number | undefined): sportId is SportId {
  return sportId !== undefined && (AFFILIATED_SPORT_IDS as readonly number[]).includes(sportId)
}
